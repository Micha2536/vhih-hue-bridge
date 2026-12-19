import http from 'node:http';
import fs from 'node:fs';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {init,save,read,stateFile,equal,localIp} from './storage.mjs';
import {pair} from './pair.mjs';

import {checkHomeePorts} from './ports.mjs';

await checkHomeePorts();
const {config,creds}=init();
const port=Number(process.env.PANEL_PORT||8080);
let child, wanted=Boolean(config.key), busy=false, seq=0, retry;
const waiting=new Map();
const files={'/':'text/html','/panel.js':'text/javascript','/monitor.js':'text/javascript',
  '/panel.css':'text/css','/monitor.css':'text/css','/bridge.svg':'image/svg+xml'};
const basic='Basic '+Buffer.from('admin:'+creds.admin).toString('base64');

function start(){
  if(child||!config.key||!config.pin)return;
  clearTimeout(retry);
  wanted=true;
  const proc=fork(new URL('./worker.mjs',import.meta.url),[],{execArgv:[]});
  child=proc;
  proc.on('message',({id,data})=>waiting.get(id)?.(data));
  proc.on('error',err=>console.error('Bridge-Prozess',err.code));
  proc.on('exit',()=>{
    child=null;
    for(const finish of waiting.values())finish(null);
    if(wanted)retry=setTimeout(start,10000);
  });
}
async function stop(){
  wanted=false;
  clearTimeout(retry);
  if(!child)return;
  const proc=child;
  const exited=once(proc,'exit');
  proc.kill();
  const timeout=setTimeout(()=>proc.kill('SIGKILL'),4000);
  try{await exited}finally{clearTimeout(timeout)}
}
function workerRequest(view,command){
  if(!child?.connected||waiting.size>=32)return Promise.resolve(null);
  return new Promise(resolve=>{
    const id=++seq;
    const finish=data=>{clearTimeout(timer);waiting.delete(id);resolve(data)};
    const timer=setTimeout(()=>finish(null),command?15000:3000);
    waiting.set(id,finish);
    child.send({id,view,command},err=>{if(err)finish(null)});
  });
}
function publicConfig(){
  return {ip:config.ip,paired:Boolean(config.key),zone:config.zone,
    abfrageintervall:config.abfrageintervall,state:child?'active':wanted?'activating':'inactive'};
}
async function api(req,res){
  const json=(data,status=200)=>{
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
    res.end(JSON.stringify(data));
  };
  const error=(message,status=400)=>json({error:message},status);
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
  if(req.url==='/health')return json({ok:true});
  if(!equal(req.headers.authorization||'',basic)){
    res.setHeader('WWW-Authenticate','Basic realm="VHih Hue"');
    return error('Anmeldung erforderlich',401);
  }
  const url=new URL(req.url,'http://localhost');
  const path=url.pathname;
  if(req.method==='GET' && Object.hasOwn(files,path)){
    res.writeHead(200,{'Content-Type':files[path]+'; charset=utf-8'});
    return res.end(fs.readFileSync(new URL('../web'+(path==='/'?'/index.html':path),import.meta.url)));
  }
  if(req.method==='GET' && path==='/api/config')return json(publicConfig());
  if(req.headers['x-hue-panel']!=='1'||(req.headers['sec-fetch-site']||'same-origin')!=='same-origin')
    return error('Anfrage abgelehnt',403);
  if(req.method==='GET' && path==='/api/monitor'){
    const view=url.searchParams.get('view');
    if(view==='backup' && fs.existsSync(stateFile))return json(read(stateFile));
    if(!['status','devices','events'].includes(view))return error('Ansicht fehlt',404);
    const data=await workerRequest(view);
    if(data)return json(data);
    return error('Dienst nicht bereit',503);
  }
  if(req.method!=='POST'||!['/api/config','/api/control'].includes(path))return error('Unbekannter Pfad',404);
  if(!req.headers['content-type']?.startsWith('application/json'))return error('JSON erwartet',415);
  if(busy)return error('Aktion läuft bereits',409);
  let raw='';
  req.setEncoding('utf8');
  for await(const part of req){raw+=part;if(raw.length>4096)return error('Anfrage zu groß',413)}
  let input;
  try{input=JSON.parse(raw)}catch{return error('Ungültiges JSON')}
  if(busy)return error('Aktion läuft bereits',409);
  if(path==='/api/control'){
    const {nodeId,rid,type,value}=input||{};
    if(!Number.isSafeInteger(nodeId)||typeof rid!=='string'||!rid||![1,2,23,42].includes(type)||!Number.isInteger(value))
      return error('Ungültiger Gerätebefehl');
    const result=await workerRequest('control',{nodeId,rid,type,value});
    if(!result)return error('Keine Antwort vom Bridge-Dienst.',503);
    return result.ok?json({ok:true}):error(result.error,result.status);
  }
  busy=true;
  try {
    const {action,field,value,previous}=input||{};
    const next={...config};
    if(action==='save'){
      if(!['ip','zone','abfrageintervall'].includes(field))return error('Ungültiges Feld');
      if(config[field]!==previous)return error('Einstellung wurde bereits geändert. Bitte neu laden.',409);
      if(field==='ip'?!localIp(value):typeof value!=='boolean')return error('Ungültiger Wert');
      next[field]=value;
    }else if(action==='pair'){
      if(!localIp(config.ip)||input.ip!==config.ip)return error('Bitte zuerst die Hue-IP speichern.');
      let result;
      try{result=await pair(config.ip)}catch{return error('IP prüfen, Link-Taste drücken und erneut koppeln.',502)}
      Object.assign(next,result);
    }else if(['start','stop','restart'].includes(action)){
      if(action!=='stop' && !config.key)return error('Bitte zuerst koppeln.');
      if(action!=='start')await stop();
      if(action!=='stop')start();
      return json(publicConfig());
    }else return error('Unbekannte Aktion');
    save(next);
    Object.assign(config,next);
    return json(publicConfig());
  }finally{busy=false}
}
const server=http.createServer({requestTimeout:15000},(req,res)=>api(req,res).catch(e=>{
  console.error('Panel-Fehler',e.code||e.name);
  if(!res.headersSent)res.writeHead(500);
  res.end();
}));
server.listen(port,process.env.PANEL_BIND||'0.0.0.0',()=>{
  console.log('Hue-Panel bereit auf Port',server.address().port);
  if(wanted)start();
});
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{
  server.close();
  await stop();
  process.exit(0);
});
