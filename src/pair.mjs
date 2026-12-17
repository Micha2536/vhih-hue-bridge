import https from 'node:https';
import tls from 'node:tls';
import {localIp} from './storage.mjs';

// Pin the Hue certificate during local link-button enrollment. With an existing
// key, release the TLS socket to HTTP only after checking the fingerprint.
export function hueAgent(ip,pin) {
  if(!localIp(ip)||!pin) throw Error('Hue-Kopplung fehlt');
  const agent=new https.Agent({keepAlive:true,maxSockets:6});
  agent.createConnection=(_opts,done)=>{
    const socket=tls.connect({host:ip,port:443,rejectUnauthorized:false});
    const fail=err=>{socket.destroy();done(err)};
    socket.once('error',fail);
    socket.setTimeout(10000,()=>socket.destroy(Error('TLS timeout')));
    socket.once('secureConnect',()=>{
      socket.removeListener('error',fail);
      if(socket.getPeerCertificate().fingerprint256!==pin)
        return fail(Error('Hue-Zertifikat hat sich geändert. Bitte neu koppeln.'));
      socket.removeAllListeners('timeout');
      socket.setTimeout(0);
      done(null,socket);
    });
  };
  return agent;
}
export async function pair(ip){
  if(!localIp(ip)) throw Error('IP fehlt');
  return new Promise((resolve,reject)=>{
    const req=https.request({hostname:ip,method:'POST',path:'/api',rejectUnauthorized:false,agent:false,
      headers:{'Content-Type':'application/json'}},res=>{
      const pin=res.socket.getPeerCertificate().fingerprint256;
      let body='';
      res.on('error',reject);
      res.setEncoding('utf8');
      res.on('data',part=>{body+=part;if(body.length>16384)res.destroy(Error('Antwort zu groß'))});
      res.on('end',()=>{
        try {
          const key=JSON.parse(body)?.[0]?.success?.username;
          if(res.statusCode!==200||!pin||typeof key!=='string'||!key) throw Error('Keine Freigabe');
          resolve({pin,key});
        }catch(e){reject(e)}
      });
    });
    req.on('error',reject);
    req.setTimeout(9000,()=>req.destroy(Error('Zeitüberschreitung')));
    req.end(JSON.stringify({devicetype:'HUEVHIH#docker'}));
  });
}
