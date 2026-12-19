// Über IPC vom Panel verwalteter Bridge-Prozess.
import fs from 'fs';
import {checkHomeePorts} from './ports.mjs';

import HomeeAPI from './homeeAPI.mjs';
import {identity,loadBase,reconcile} from './bridge22/bestand.mjs';
import {client,delay} from './bridge22/hue.mjs';
import {createMonitor} from './bridge22/monitor.mjs';
import {connect} from './bridge22/werte.mjs';

import {init,atomic,read,stateFile as file} from './storage.mjs';
const credentials=init();
const {config}=credentials;
const hue=client(config);
const monitor=createMonitor();
const log=(...args)=>console.log(new Date().toISOString(),'[Hue]',...args);
let control;
process.on('message',async ({id,view,command})=>{
  if(view==='control'){
    let data=null;
    try{if(control)data=await control(command)}catch{monitor.record('error','Panel-Befehl fehlgeschlagen')}
    if(process.connected)process.send({id,data});
    return;
  }
  if(['status','events','devices'].includes(view)) process.send({id,data:monitor.snapshot(view)});
});
process.once('disconnect',()=>process.exit(0));

function prepare(){
  if(!fs.existsSync(file) && fs.existsSync(file+'.bak')) throw Error('Speicherstand fehlt');
  return loadBase(fs.existsSync(file)?read(file):null);
}

function store(entries) {
  const json=JSON.stringify({version:1,identity,entries},null,2);
  if (fs.existsSync(file)) atomic(file+'.bak',fs.readFileSync(file));
  atomic(file,json);
  return json;
}

async function start(base) {
  let data;
  try { data=await hue.snapshot(); }
  catch(e) { monitor.failure('Hue-Verbindung',e); throw e; }
  monitor.success();
  const model=reconcile(base,data);
  for (const warning of model.warnings) log(warning);
  const nodes=model.entries.map(e=>e.node);
  await checkHomeePorts();
  const api=new HomeeAPI(identity,credentials);
  let source='event';
  const runtime=connect(model,(value,origin)=>{
    api.send(JSON.stringify(value));
    monitor.update(value,origin==='local'?'local':source);
  },hue.put,(...args)=>{log(...args);monitor.report(...args)});
  const refresh=['light','grouped_light','zigbee_connectivity','motion','device_power','light_level','temperature'];
  for (const kind of refresh) for (const item of data[kind]) runtime.event(item,false,false);
  log(identity,nodes.length,'Geräte,',nodes.reduce((n,x)=>n+x.attributes.length,0),'Attribute');
  for (const id of model.added) {
    const row=model.entries.find(e=>e.node.id===id);
    log('Zusätzliches Gerät',id,row.node.name,row.node.attributes.map(a=>a.id).join(', '));
  }
  store(model.entries);
  monitor.ready(model);
  control=runtime.control;
  api.setNodes(nodes);
  api.on('PUT:attributes',(id,node,target)=>{
    runtime.command(id,node,target).catch(err=>{
      log('PUT',id,err.message);
      monitor.record('error','Schaltbefehl fehlgeschlagen',undefined,Number(id));
    });
  });
  api.on('tool-login',message=>monitor.record('system','homee-tool.de · '+message));
  api.wss.on('connection',ws=>{
    monitor.socket(ws);
    ws.on('error',err=>log('WebSocket',err.message));
  });
  api.start();

  // Eine spätere Antwort des Abgleichs darf neuere Events nicht überschreiben.
  const revisions=new Map();
  async function sync(kinds) {
    for (const kind of kinds) {
      const before=new Map(revisions);
      const list=await hue.get(kind);
      monitor.read();
      for (const item of list) {
        if (before.get(item.id)===revisions.get(item.id)) {
          source='sync';
          try { runtime.event(item,true,false); } finally { source='event'; }
          revisions.set(item.id,(revisions.get(item.id)||0)+1);
        }
      }
    }
  }
  if (config.abfrageintervall===true) {
    const poll=async()=>{
      try { await sync(['light']); } catch (e) { log('Lichtabgleich',e.message); }
      setTimeout(poll,35000);
    };
    setTimeout(poll,30000);
  }
  let retry=1000;
  let recovering=false;
  for (;;) {
    try {
      if (recovering) {
        await sync(refresh);
        log('Hue-Werte nach Verbindungsfehler abgeglichen');
        recovering=false;
      }
      const events=await hue.events();
      monitor.success();
      for (const event of events) {
        if (event.type==='delete' || event.type==='add') {
          monitor.changed();
          log('Bestandsänderung – beim nächsten Start prüfen');
          continue;
        }
        for (const item of event.data) {
          if (!item || !item.id) continue;
          revisions.set(item.id,(revisions.get(item.id)||0)+1);
          runtime.event(item);
        }
      }
      retry=1000;
      if (!events.length) await delay(500);
    } catch (e) {
      recovering=true;
      monitor.failure('Hue-Verbindung',e);
      log('Hue Eventstream',e.message,'– neuer Versuch in',retry/1000,'s');
      await delay(retry);
      retry=Math.min(30000,retry*2);
    }
  }
}

async function run() {


  // Solange die Erkennung fehlschlägt, keine leere Liste anbieten.
  for (;;) {
    try { return await start(prepare()); }
    catch (err) {
      monitor.failure('Start',err);
      log('Start fehlgeschlagen',err.message,'– erneute Prüfung in 30 s');
      await delay(30000);
    }
  }
}
run().catch(e=>{log('Start abgebrochen',e.message);process.exitCode=1;});
