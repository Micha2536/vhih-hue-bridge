import {hueAgent} from '../pair.mjs';
import https from 'https';

export const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
export const resources=['light','room','zone','grouped_light','device','zigbee_connectivity',
  'device_power','temperature','light_level','motion'];

export function client(config) {
  if (!config.ip || !config.key) throw Error('Hue-Konfiguration unvollständig');
  const agent=hueAgent(config.ip,config.pin);
  async function request(path, body) {
    const events=path==='/eventstream/clip/v2';
    const raw=await new Promise((resolve,reject)=>{
      let timer,finished=false;
      function stopWaiting(){
        finished=true;
        clearTimeout(timer);
      }
      // A long poll may remain silent indefinitely. Check reachability
      // independently without discarding the outstanding event request.
      async function probe(){
        try{
          await get('bridge');
        }catch(error){
          if(!finished)req.destroy(error);
          return;
        }
        if(!finished)timer=setTimeout(probe,120000);
      }
      const req=https.request('https://'+config.ip+path,{
        method:body?'PUT':'GET',agent,
        headers:{'hue-application-key':config.key,...(body?{'Content-Type':'application/json'}:{})}
      },res=>{
        let data='';
        res.on('error',reject);
        res.on('aborted',()=>reject(Error('Antwort abgebrochen')));
        if (res.statusCode<200 || res.statusCode>=300 || /html/i.test(res.headers['content-type']||'')) {
          reject(Error(path+' HTTP '+res.statusCode+' '+(res.headers['content-type']||'')));
          res.destroy();
          return;
        }
        res.setEncoding('utf8');
        if(events)res.once('data',()=>{
          stopWaiting();
          req.setTimeout(12000);
        });
        res.on('data',chunk=>{
          data+=chunk;
          if (data.length>8*1024*1024) res.destroy(Error('Antwort zu groß'));
        });
        res.on('end',()=>resolve(data));
      });
      req.on('error',reject);
      req.on('timeout',()=>req.destroy(Error('Timeout '+path)));
      req.setTimeout(events?0:12000);
      if(events){
        req.setSocketKeepAlive(true,30000);
        req.once('close',stopWaiting);
        timer=setTimeout(probe,120000);
      }
      req.end(body?JSON.stringify(body):undefined);
    });
    let parsed;
    try { parsed=JSON.parse(raw); } catch { throw Error('Ungültiges JSON '+path); }
    if (events) {
      if (!Array.isArray(parsed)||!parsed.every(e=>e && Array.isArray(e.data))) throw Error('Eventformat ungültig');
      return parsed;
    }
    if (!parsed || !Array.isArray(parsed.data) || !Array.isArray(parsed.errors) || parsed.errors.length)
      throw Error('Hue lehnt Anfrage ab '+path+' '+String(parsed && parsed.errors && parsed.errors[0] && parsed.errors[0].description || ''));
    return parsed.data;
  }
  async function get(kind) {
    const list=await request('/clip/v2/resource/'+kind);
    if (!list.every(x=>x && x.type===kind && typeof x.id==='string' && x.id)) throw Error('Ungültige Ressource '+kind);
    return list;
  }
  return {
    async snapshot() {
      const result={zonesOff:config.zone!==true};
      for (const kind of resources) {
        result[kind]=kind==='zone' && result.zonesOff ? [] : await get(kind);
      }
      return result;
    },
    get,
    events:()=>request('/eventstream/clip/v2'),
    async put(kind,id,body) {
      const data=await request('/clip/v2/resource/'+kind+'/'+encodeURIComponent(id),body);
      if (!data.length) throw Error('Hue hat keine Änderung bestätigt');
    }
  };
}
