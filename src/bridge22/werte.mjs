import {rgbtoxy,xytorgb} from './farbe.mjs';

export function connect(model,send,write,log=console.log) {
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
    let body;
    switch(a.type) {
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
        if (a.instance!==0) throw Error('Unbekannte Aktion '+id);
        body={alert:{action:'breathe'}};
        break;
      default: throw Error('Unbekannter Typ '+a.type);
    }
    const kind=row.kind==='light'?'light':'grouped_light';
    log('homee → Hue',row.node.id,a.id,n);
    await write(kind,row.rid,body);
    log('Hue akzeptiert',a.id);
    if (a.type===177) update(a,0,true,true,'local');
  }
  return {event,command};
}
