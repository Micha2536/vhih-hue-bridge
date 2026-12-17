import Node from '../node.mjs';
import Attribute from '../attribute.mjs';

export const identity = 'HUEBRIDGE';
const buttons = ['Hue Smart button','Friends of Hue Switch','Works with Hue Switch',
  'Hue tap dial switch','Hue wall switch module','Hue dimmer switch'];
const motions = ['Hue motion sensor','Hue outdoor motion sensor','Occupancy sensor'];
const sensorTypes = {button:40, device_power:8, motion:25, light_level:11, temperature:5};
const offsets = {light:100,room:200,zone:300,device:400,relative_rotary:500};
const colors = '7001020%3B16419669%3B12026363%3B16525995';
const copy = obj => JSON.parse(JSON.stringify(obj));
function requireOk(ok, reason) {
  if (!ok) throw new Error(reason);
}

function check(entries) {
  const ids = new Set(), attrs = new Set(), resources = new Set(), services = new Set();
  for (const {node,kind,rid,pins} of entries) {
    const id = node.id;
    requireOk(Number.isSafeInteger(id) && id>0 && !ids.has(id) && offsets[kind] && node.attributes.length,
      'Ungültiges oder doppeltes Gerät '+id);
    ids.add(id);
    if (rid) {
      requireOk(!resources.has(rid),'Doppelte Hue-Ressource bei '+id);
      resources.add(rid);
    }
    for (const a of node.attributes) {
      requireOk(a.node_id===id && Number.isSafeInteger(a.id) && a.id>id*10 && a.id<id*10+10 &&
        !attrs.has(a.id),'Ungültige oder doppelte Attribut-ID '+a.id);
      attrs.add(a.id);
      if (kind==='device' || kind==='relative_rotary') {
        requireOk(pins[a.id] && !services.has(pins[a.id]),'Dienst fehlt oder doppelt für '+a.id);
        services.add(pins[a.id]);
      }
    }
  }
}

export function loadBase(saved) {
  if(saved===null)return {entries:[]};
  requireOk(saved.version===1 && saved.identity===identity && saved.entries?.length,'Unbekannter Speicherstand');
  check(saved.entries);
  return {entries:copy(saved.entries)};
}

function attribute(id,slot,type,min,max,value,unit='',step=1,editable=1,instance=0) {
  const a=new Attribute(id*10+slot,id,instance,min,max,value,value,0,unit,step,editable,type,type===23?colors:'');
  if (type===177) a.name='Identifikation';
  return a;
}

function createNode(id,kind,item,pins) {
  const list=[];
  const add=(...args)=>list.push(attribute(id,...args));
  let name=item.metadata.name, profile=1002;
  if (kind==='light' || kind==='room' || kind==='zone') {
    const group=kind!=='light';
    if (group) name=(kind==='room'?'Raum ':'Zone ')+name;
    if (group || item.on) add(1,1,0,1,0);
    if (group || item.dimming) add(2,2,0,100,0,'%25',kind==='zone'?1:0.01);
    if (group || item.color) add(3,23,0,16777215,0);
    const ct=item.color_temperature;
    if (group) add(4,42,150,500,150,'ct');
    else if (ct && ct.mirek_valid && Number.isFinite(ct.mirek) && ct.mirek_schema)
      add(4,42,ct.mirek_schema.mirek_minimum,ct.mirek_schema.mirek_maximum,ct.mirek,'ct');
    if (!group && item.alert?.action_values?.includes('breathe')) add(5,177,0,1,0);
    if (!group && list.length<=2) profile=16;
  } else if (kind==='relative_rotary') {
    profile=14;
    add(1,2,0,100,0,'%25',0.01);
    pins[id*10+1]=item.services.find(s=>s.rtype===kind).rid;
  } else {
    profile=buttons.includes(item.product_data.product_name)?26:4015;
    let instance=0;
    item.services.forEach(({rtype,rid},index)=>{
      const slot=index+1;
      if (rtype==='device_power') add(slot,8,0,100,0,'%',0.01,0);
      else if (profile===26 && rtype==='button') add(slot,40,1,2,2,'',1,0,instance++);
      else if (profile===4015 && rtype==='motion') add(slot,25,0,1,0,'',1,0);
      else if (profile===4015 && rtype==='temperature') add(slot,5,-50,100,0,'°C',0.01,0);
      else if (profile===4015 && rtype==='light_level') add(slot,11,0,100000,0,'Lux',0.01,0);
      else return;
      pins[id*10+slot]=rid;
    });
  }
  return new Node(name,id,profile,list);
}

export function reconcile(base, snapshot) {
  const entries=copy(base.entries);
  const online=new Set(), zigbee=new Map(), added=[], warnings=[];
  const previousState=new Map(entries.map(e=>[e.node.id,e.node.state]));

  const grouped=new Set(snapshot.grouped_light.map(g=>g.id));
  function add(kind,item,rid) {
    const prefix=kind==='light'?'lights':kind==='room'||kind==='zone'?'groups':'sensors';
    const match=new RegExp('^/'+prefix+'/([0-9]+)$').exec(item.id_v1);
    requireOk(match && rid && item.metadata && item.metadata.name,'Unvollständige Hue-Ressource '+kind+' '+item.id);
    const id=offsets[kind]+Number(match[1]);
    let row=entries.find(e=>e.rid===rid);
    if (row) requireOk(row.kind===kind && row.node.id===id,'Geänderte Hue-Nummer bei Gerät '+row.node.id);
    else {
      row=entries.find(e=>e.node.id===id);
      if (row) {
        requireOk(!row.rid && row.kind===kind && row.node.name===createNode(id,kind,item,{}).name,
          'ID '+id+' bereits anderweitig belegt. Keine Neuzuordnung.');
        row.rid=rid;
      } else {
        const pins={};
        const node=createNode(id,kind,item,pins);
        row={node,kind,rid,pins};
        entries.push(row);
        added.push(id);
      }
    }
    requireOk(!online.has(id),'Doppeltes Hue-Gerät '+id);
    online.add(id);
    if (kind==='device') {
      for (const a of row.node.attributes) {
        const s=item.services.find(s=>s.rid===row.pins[a.id]);
        requireOk(s && sensorTypes[s.rtype]===a.type,'Sensor-Dienst geändert oder fehlt bei '+a.id);
      }
      for (const s of item.services) {
        if (s.rtype==='zigbee_connectivity') zigbee.set(s.rid,id);
      }
    }
    return row;
  }

  for (const item of snapshot.light) add('light',item,item.id);
  for (const kind of ['room','zone']) for (const item of snapshot[kind]) {
    const s=item.services.find(s=>s.rtype==='grouped_light');
    requireOk(s && grouped.has(s.rid),'Gruppendienst fehlt '+item.id_v1);
    add(kind,item,s.rid);
  }
  for (const item of snapshot.device) {
    if (!String(item.id_v1).startsWith('/sensors/')) continue;
    const product=item.product_data && item.product_data.product_name;
    if (!buttons.includes(product) && !motions.includes(product)) continue;
    add('device',item,item.id);
    const dial=item.services.find(s=>s.rtype==='relative_rotary');
    if (dial) add('relative_rotary',item,dial.rid);
  }
  requireOk(online.size>0,'Keine unterstützten Hue-Geräte gefunden');
  for (const kind of ['light','room','device','zone']) {
    const known=base.entries.filter(e=>e.kind===kind);
    if (kind==='zone' && snapshot.zonesOff) continue;
    requireOk(!known.length || known.some(e=>online.has(e.node.id)), 'Keine bekannten Geräte für '+kind);
  }
  check(entries);
  const missing=entries.filter(e=>!online.has(e.node.id)).map(e=>e.node.id);
  if (missing.length) warnings.push('Reserviert, bei Hue nicht gefunden: '+missing.join(', '));
  for (const e of entries) {
    if (!online.has(e.node.id)) {
      if (!e.missing) e.stateBeforeMissing=previousState.get(e.node.id);
      e.missing=true;
      e.node.state=2;
    }
    else if (e.missing) {
      e.node.state=e.stateBeforeMissing || 1;
      delete e.missing;
      delete e.stateBeforeMissing;
    }
    else if (['zone','room','relative_rotary'].includes(e.kind)) e.node.state=1;
  }
  for (const z of snapshot.zigbee_connectivity) {
    if (zigbee.has(z.id)) continue;
    const lamp=snapshot.light.find(l=>l.owner && z.owner && l.owner.rid===z.owner.rid);
    if (lamp) zigbee.set(z.id,entries.find(e=>e.rid===lamp.id).node.id);
  }
  return {entries,online,added,missing,warnings,zigbee};
}
