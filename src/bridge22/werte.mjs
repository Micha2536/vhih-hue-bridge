import {rgbtoxy,xytorgb} from './farbe.mjs';

export function connect(model,send,write,log=console.log) {
  // Panel capabilities live only in memory. Never extend paired homee nodes.
  const controls=model.controls=new Map(), pending=new Set();
  const commands=new Map(), lights=new Map(), sensors=new Map(), nodes=new Map();
  for (const row of model.entries) {
    const {node,kind,rid,pins}=row;
    nodes.set(node.id,node);
    if (!model.online.has(node.id)) continue;
    if (['light','room','zone'].includes(kind)) lights.set(rid,row);
    for (const a of node.attributes) {
      if (a.editable) commands.set(a.id,{row,a});
      if (pins[a.id]) sensors.set(pins[a.id],a);
    }
  }

  function update(a,value,notify,force=false,source='event') {
    if (!a || !Number.isFinite(value) || value<a.minimum || value>a.maximum) return;
    if (!force && a.current_value===value && a.target_value===value) return;
    if (a.current_value!==value) {
      a.last_value=a.current_value;
      a.last_changed=Math.floor(Date.now()/1000);
    }
    a.current_value=a.target_value=value;
    if (notify) send({attribute:a},source);
  }

  function event(msg,notify=true,direct=true) {
    if (!msg || !msg.id) return;
    const type=msg.type;
    if (type==='light'||type==='grouped_light') {
      const row=lights.get(msg.id);
      if (!row || (row.kind==='light')!==(type==='light')) return;
      const c=controls.get(row.node.id)||{};
      controls.set(row.node.id,c);
      const group=type==='grouped_light';
      if(typeof msg.on?.on==='boolean') c[1]={min:0,max:1,value:Number(msg.on.on)};
      if(msg.dimming){
        const min=Math.max(1,Math.ceil(msg.dimming.min_dim_level??c[2]?.min??1));
        if(min<=100)c[2]={min,max:100,value:msg.dimming.brightness??c[2]?.value??null};
      }
      if(msg.color && (group||msg.color.xy||msg.color.gamut))
        c[23]={min:1,max:0xffffff,value:xytorgb(msg.color.xy||{})??c[23]?.value??null};
      const temp=msg.color_temperature;
      if(temp){
        const min=temp.mirek_schema?.mirek_minimum??c[42]?.min??(group?153:null);
        const max=temp.mirek_schema?.mirek_maximum??c[42]?.max??(group?500:null);
        if(Number.isInteger(min)&&Number.isInteger(max)&&min>0&&max>min)
          c[42]={min,max,value:temp.mirek_valid===false?null:temp.mirek??null};
      }
      const byType=t=>row.node.attributes.find(a=>a.type===t);
      if (msg.on && typeof msg.on.on==='boolean') update(byType(1),Number(msg.on.on),notify,direct);
      if (msg.dimming) update(byType(2),msg.dimming.brightness,notify,direct);
      const ct=msg.color_temperature;
      if (ct && ct.mirek_valid!==false && (type==='grouped_light'||ct.mirek_valid===true))
        update(byType(42),ct.mirek,notify,direct);
      if (msg.color && msg.color.xy) update(byType(23),xytorgb(msg.color.xy),notify,direct);
      return;
    }
    if (type==='zigbee_connectivity') {
      const node=nodes.get(model.zigbee.get(msg.id));
      if (!node || !msg.status) return;
      const state=msg.status==='connected'?1:2;
      if (node.state===state) return;
      node.state=state;
      node.state_changed=Math.floor(Date.now()/1000);
      if (notify) send({node});
      return;
    }
    const a=sensors.get(msg.id);
    if (!a) return;
    if (type==='motion' && a.type===25 && msg.motion && msg.motion.motion_valid!==false && typeof msg.motion.motion==='boolean')
      update(a,Number(msg.motion.motion),notify);
    if (type==='device_power' && a.type===8 && msg.power_state) update(a,msg.power_state.battery_level,notify);
    if (type==='temperature' && a.type===5 && msg.temperature && msg.temperature.temperature_valid!==false)
      update(a,msg.temperature.temperature,notify);
    if (type==='light_level' && a.type===11 && msg.light && msg.light.light_level_valid!==false)
      update(a,msg.light.light_level,notify);
    if (type==='button' && a.type===40 && msg.button && direct) {
      if (msg.button.last_event==='initial_press') update(a,1,notify,true);
      if (msg.button.last_event==='short_release') update(a,2,notify,true);
    }
    if (type==='relative_rotary' && a.type===2 && msg.relative_rotary && direct) {
      const e=msg.relative_rotary.last_event;
      const r=e && e.rotation;
      if (!r || !['clock_wise','counter_clock_wise'].includes(r.direction)) return;
      const change=r.steps/(r.direction==='clock_wise'?3:-3);
      update(a,Math.max(0,Math.min(100,a.current_value+change)),notify,true);
    }
  }

  async function command(id,nodeId,target) {
    const hit=commands.get(Number(id));
    if (!hit || (Number(nodeId)!==0 && nodeId!=null && Number(nodeId)!==hit.row.node.id))
      throw Error('Unbekanntes, fehlendes oder unpassendes Ziel '+id);
    const {row,a}=hit;
    const n=Number(target);
    if (target==null || !String(target).trim() || !Number.isFinite(n) || n<a.minimum || n>a.maximum ||
      (a.step_value===1 && !Number.isInteger(n))) throw Error('Ungültiger Wert für '+id);
    if (row.kind==='relative_rotary') return update(a,n,true,true,'local');
    const body=lightBody(a.type,n,a.instance);
    const kind=row.kind==='light'?'light':'grouped_light';
    log('homee → Hue',row.node.id,a.id,n);
    await write(kind,row.rid,body);
    log('Hue akzeptiert',a.id);
    if (a.type===177) update(a,0,true,true,'local');
  }
  function lightBody(type,n,instance){
    let body;
    switch(type) {
      case 1: body={on:{on:n===1}}; break;
      case 2: body={on:{on:true},dimming:{brightness:n}}; break;
      case 42: body={on:{on:true},color_temperature:{mirek:n}}; break;
      case 23: {
        const xy=rgbtoxy(n);
        if (!xy) throw Error('Schwarz hat keine xy-Koordinate, bitte ausschalten');
        body={on:{on:true},color:{xy}};
        break;
      }
      case 177:
        if (instance!==0) throw Error('Unbekannte Aktion');
        body={alert:{action:'breathe'}};
        break;
      default: throw Error('Unbekannter Typ '+type);
    }
    return body;
  }

  async function control({nodeId,rid,type,value}){
    const row=lights.get(rid);
    const range=controls.get(nodeId)?.[type];
    if(!row||row.node.id!==nodeId||row.node.state===2||row.missing||!model.online.has(nodeId))
      return {status:409,error:'Gerät ist nicht verfügbar. Bitte Liste aktualisieren.'};
    if(![1,2,23,42].includes(type)||!range||!Number.isInteger(value)||value<range.min||value>range.max)
      return {status:400,error:'Funktion oder Wert wird nicht unterstützt.'};
    if(pending.has(nodeId))return {status:409,error:'Für dieses Gerät läuft bereits ein Befehl.'};
    pending.add(nodeId);
    try{
      await write(row.kind==='light'?'light':'grouped_light',rid,lightBody(type,value));
      log('Panel → Hue',nodeId,row.node.attributes.find(a=>a.type===type)?.id,value,type);
      return {ok:true};
    }catch{
      log('Panel-Fehler',nodeId);
      return {status:502,error:'Hue hat den Befehl nicht bestätigt.'};
    }finally{pending.delete(nodeId)}
  }
  return {event,command,control};
}
