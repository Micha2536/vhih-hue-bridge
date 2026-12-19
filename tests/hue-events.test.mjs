import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import http from 'node:http';
import {once} from 'node:events';
import {client} from '../src/bridge22/hue.mjs';

async function setup(t,respond){
  const server=http.createServer(respond);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.close();server.closeAllConnections()});
  const ms=setTimeout;
  // Speed up the idle probe only. Exercise real request and socket events.
  t.mock.method(globalThis,'setTimeout',(fn,n,...args)=>ms(fn,n===120000?50:n,...args));
  t.mock.method(https,'request',(url,options,callback)=>{
    const req=http.request({host:'127.0.0.1',port:server.address().port,path:new URL(url).pathname,
      method:options.method,agent:false},callback);
    const timeout=req.setTimeout.bind(req);
    req.setTimeout=(n,cb)=>timeout(n===12000?200:n===120000?50:n,cb);
    return req;
  });
  return client({ip:'192.168.1.1',key:'test',pin:'test'});
}

test('Ruhephase mit zwei erfolgreichen Prüfungen erhält die ursprüngliche Hue-Abfrage',{timeout:4000},async t=>{
  let pending, probes=0, events=0;
  const hue=await setup(t,(req,res)=>{
    if(req.url==='/eventstream/clip/v2'){
      events++;
      pending=res;
      return;
    }
    assert.equal(req.url,'/clip/v2/resource/bridge');
    res.end(JSON.stringify({errors:[],data:[{id:'one',type:'bridge'}]}));
    if(++probes===2)pending.end('[{"type":"update","data":[]}]');
  });
  assert.deepEqual(await hue.events(),[{type:'update',data:[]}]);
  assert.equal(events,1);
  assert.equal(probes,2);
});

test('Fehler bei der Erreichbarkeitsprüfung beendet die Abfrage und erlaubt erneuten Abruf',{timeout:4000},async t=>{
  let events=0;
  const hue=await setup(t,(req,res)=>{
    if(req.url==='/eventstream/clip/v2'){
      if(++events===2)res.end('[]');
    }else res.writeHead(503).end();
  });
  await assert.rejects(hue.events(),/HTTP 503/);
  assert.deepEqual(await hue.events(),[]);
});

test('Normale Abfragen und unvollständige JSON-Antworten behalten ihr Zeitlimit',{timeout:4000},async t=>{
  const hue=await setup(t,(req,res)=>{
    if(req.url==='/eventstream/clip/v2')res.write('[');
  });
  await assert.rejects(hue.get('light'),/Timeout/);
  await assert.rejects(hue.events(),/Timeout|abgebrochen/);
});
