import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {loadBase,reconcile,identity} from '../src/bridge22/bestand.mjs';
import {connect} from '../src/bridge22/werte.mjs';
import HomeeAPI from '../src/homeeAPI.mjs';
import {createMonitor} from '../src/bridge22/monitor.mjs';
import {WebSocket} from 'ws';
import {randomBytes,createHash} from 'node:crypto';

const fixture=()=>({
  light:[{id:'sample-light',id_v1:'/lights/1',metadata:{name:'Demo'},on:{on:false},dimming:{brightness:40}}],
  room:[],zone:[],grouped_light:[],zigbee_connectivity:[],
  device:[{id:'button',id_v1:'/sensors/9',metadata:{name:'Test'},product_data:{product_name:'Hue Smart button'},
    services:[{rid:'button1',rtype:'button'},{rid:'power',rtype:'device_power'}]}]
});
test('Stabile IDs, neue Geräte und kollidierende Nummern',async()=>{
  const data=fixture();
  const first=reconcile(loadBase(null),data);
  const base=loadBase({identity,version:1,entries:first.entries});
  data.device[0].services.reverse();
  data.light.push({...data.light[0],id:'second',id_v1:'/lights/2'});
  const model=reconcile(base,data);
  assert.deepEqual(model.added,[102]);
  const sent=[],puts=[];
  const rt=connect(model,x=>sent.push(x),async(...args)=>puts.push(args),()=>{});
  rt.event({id:'button1',type:'button',button:{last_event:'initial_press'}});
  assert.equal(sent[0].attribute.id,4091);
  await rt.command(1011,101,1);
  assert.deepEqual(puts[0],['light','sample-light',{on:{on:true}}]);
  data.light[0].id='changed';
  assert.throws(()=>reconcile(base,data),/belegt/);
  data.light=[];
  assert.throws(()=>reconcile(base,data),/Keine bekannten/);
});
test('homee-Anmeldung, WebSocket und Befehle',async t=>{
  const token=randomBytes(32).toString('hex');
  const app=new HomeeAPI(identity,{identity:{uid:'demo',token},creds:{homee:'demo-login'}});
  app.setNodes([{id:101}]);
  app.server.listen(0,'127.0.0.1');
  await once(app.server,'listening');
  t.after(()=>app.server.close());
  const host='127.0.0.1:'+app.server.address().port;
  const login=pass=>fetch('http://'+host+'/access_token',{method:'POST',headers:{Authorization:'Basic '+Buffer.from('homee:'+pass).toString('base64')}});
  assert.equal((await login('wrong')).status,401);
  assert.equal(new URLSearchParams(await (await login('demo-login')).text()).get('access_token'),token);
  const ws=new WebSocket('ws://'+host+'/connection?access_token='+token);
  t.after(()=>ws.terminate());
  await once(ws,'open');
  ws.send('GET:nodes');
  assert.deepEqual(JSON.parse((await once(ws,'message'))[0]),{nodes:[{id:101}]});
  ws.send('PUT:nodes/0/attributes?IDs=1011&target_value=1');
  assert.deepEqual((await once(app,'PUT:attributes')).slice(0,3),['1011','0','1']);
});
test('Panel ohne Kopplung, Login, Zugriffsschutz und Neustart',{timeout:15000},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vhih-'));
  let proc;
  t.after(()=>{proc?.kill();fs.rmSync(dir,{recursive:true,force:true})});
  async function boot(){
    proc=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,PANEL_BIND:'127.0.0.1',PANEL_PORT:'0',DATA_DIR:dir},stdio:['ignore','pipe','inherit']});
    const line=String((await once(proc.stdout,'data'))[0]);
    return 'http://127.0.0.1:'+Number(line.trim().split(' ').pop());
  }
  const url=await boot();
  const get=name=>JSON.parse(fs.readFileSync(path.join(dir,name+'.json')));
  const headers={authorization:'Basic '+Buffer.from('admin:'+get('access').admin).toString('base64')};
  assert.equal((await fetch(url+'/')).status,401);
  assert.equal((await fetch(url+'/',{headers})).status,200);
  assert.notEqual((await fetch(url+'/data/config.json',{headers})).status,200);
  const cfg=await (await fetch(url+'/api/config',{headers})).json();
  assert.equal(cfg.paired,false);
  assert(!('key' in cfg));
  const save=(value,extra={})=>fetch(url+'/api/config',{method:'POST',headers:{...headers,'Content-Type':'application/json',...extra},body:JSON.stringify({action:'save',field:'ip',value,previous:''})});
  assert.equal((await save('192.168.1.5')).status,403);
  const panel={'X-Hue-Panel':'1'};
  assert.equal((await save('127.0.0.1',panel)).status,400);
  assert.equal((await save('192.168.1.5',panel)).status,200);
  const saved=get('identity');
  proc.kill();
  await once(proc,'exit');
  const next=await boot();
  assert.deepEqual(get('identity'),saved);
  assert.equal((await (await fetch(next+'/api/config',{headers})).json()).ip,'192.168.1.5');
});

test('homee-Portprüfung erkennt TCP und UDP getrennt und gibt Ports wieder frei',async()=>{
  const {checkHomeePorts}=await import('../src/ports.mjs');
  const tcp=(await import('node:net')).createServer();
  const udp=(await import('node:dgram')).createSocket('udp4');
  tcp.listen(7681,'0.0.0.0');
  await once(tcp,'listening');
  try { await assert.rejects(checkHomeePorts(),/TCP-Port 7681 ist belegt/); }
  finally { tcp.close(); }
  udp.bind(15263,'0.0.0.0');
  await once(udp,'listening');
  try { await assert.rejects(checkHomeePorts(),/UDP-Port 15263 ist belegt/); }
  finally { udp.close(); }
  await checkHomeePorts();
  await checkHomeePorts();
});

test('homee-tool.de: Preflight, Login, v2 und Geräteliste', {timeout:6000},async t=>{
  const token=randomBytes(32).toString('hex');
  const app=new HomeeAPI(identity,{identity:{uid:'demo',token},creds:{homee:'demo-login'}});
  const battery={id:4091,node_id:409,type:8,unit:'%',current_value:72};
  const sensor={id:409,name:'A Küche 50%',attributes:[battery]};
  const lamp={id:101,name:'Spot',attributes:[{id:1012,type:2,unit:'%25'}]};
  app.setNodes([sensor,lamp]);
  app.server.listen(0,'127.0.0.1');
  await once(app.server,'listening');
  t.after(()=>app.server.close());
  const host='127.0.0.1:'+app.server.address().port;
  const url='http://'+host+'/access_token',origin='http://homee-tool.de';
  const monitor=createMonitor(),messages=[];
  app.on('tool-login',message=>messages.push(message));
  app.wss.on('connection',ws=>monitor.socket(ws));
  const preflight=o=>fetch(url,{method:'OPTIONS',headers:{origin:o,
    'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization',
    'Access-Control-Request-Private-Network':'true'}});
  const denied=await preflight(origin+'.example.org');
  assert.equal(denied.status,403);
  assert.equal(denied.headers.get('access-control-allow-origin'),null);
  const allowed=await preflight(origin);
  assert.equal(allowed.status,204);
  assert.equal(allowed.headers.get('access-control-allow-origin'),origin);
  assert.match(allowed.headers.get('access-control-allow-headers'),/Authorization/);
  assert.equal(allowed.headers.get('access-control-allow-private-network'),'true');
  const login=pass=>fetch(url,{method:'POST',headers:{origin,
    'Content-Type':'application/x-www-form-urlencoded',
    Authorization:'Basic '+Buffer.from('homee:'+createHash('sha512').update(pass).digest('hex')).toString('base64')},
    body:'device_name=DevApp&device_hardware_id=HTML&device_os=5&device_type=4&device_app=0'});
  const wrong=await login('wrong');
  assert.equal(wrong.status,401);
  assert.equal(wrong.headers.get('access-control-allow-origin'),origin);
  const response=await login('demo-login');
  assert.equal(response.status,200);
  assert.equal(response.headers.get('access-control-allow-origin'),origin);
  const ticket=new URLSearchParams(await response.text()).get('access_token');
  assert.ok(ticket && ticket!==token);
  const connectTool=()=>new WebSocket('ws://'+host+'/connection?access_token='+ticket,'v2',{origin});
  const ws=connectTool();
  t.after(()=>ws.terminate());
  await once(ws,'open');
  assert.equal(ws.protocol,'v2');
  ws.send('get:all');
  const {all}=JSON.parse((await once(ws,'message'))[0]);
  assert.deepEqual(all.nodes.map(n=>n.id),[-1,409,101]);
  assert.deepEqual(all.nodes[0].attributes.map(a=>a.type),[311,312,313]);
  assert.equal(decodeURIComponent(all.nodes[1].name),sensor.name);
  for(const node of all.nodes.slice(1))assert.equal(decodeURIComponent(node.attributes[0].unit),'%');
  ws.send('get:nodes');
  assert.deepEqual(JSON.parse((await once(ws,'message'))[0]).nodes,all.nodes);
  ws.send('get:nodes/409');
  assert.deepEqual(JSON.parse((await once(ws,'message'))[0]).node,all.nodes[1]);
  app.send(JSON.stringify({attribute:battery}));
  assert.equal(JSON.parse((await once(ws,'message'))[0]).attribute.unit,'%25');
  app.send(JSON.stringify({node:sensor}));
  assert.deepEqual(JSON.parse((await once(ws,'message'))[0]).node,all.nodes[1]);
  assert.equal(battery.unit,'%');
  assert.equal(app.nodes.length,2);
  assert.deepEqual(app.nodesFor({}),[sensor,lamp]);
  assert.equal(all.settings.uid,'demo');
  assert.deepEqual(messages,['Browser-Voranfrage erlaubt','Anmeldung abgelehnt (401)','Anmeldung erfolgreich']);
  assert.equal(monitor.snapshot('status').clients,0);
  assert.equal(monitor.snapshot('events').events[0].text,'homee-tool.de verbunden');
  const replay=connectTool();
  await assert.rejects(once(replay,'open'));
});
