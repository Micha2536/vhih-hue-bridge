import fs from 'node:fs';
import path from 'node:path';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {isIPv4} from 'node:net';

export const dir = path.resolve(process.env.DATA_DIR || 'data');
export const stateFile=path.join(dir,'HUEBRIDGE-22.json');
const configFile=path.join(dir,'config.json');
const credentialFile=path.join(dir,'access.json');
const uidFile=path.join(dir,'identity.json');

export function atomic(file, data) {
  const temp=file+'.'+randomBytes(8).toString('hex')+'.tmp';
  fs.writeFileSync(temp,data,{mode:0o600,flag:'wx',flush:true});
  fs.renameSync(temp,file);
}
export function read(file) {
  return JSON.parse(fs.readFileSync(file,'utf8'));
}
export function save(config) {
  atomic(configFile,JSON.stringify(config,null,2));
}
export function localIp(ip) {
  return typeof ip==='string' && isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
}
export function equal(a,b){
  const x=Buffer.from(a), y=Buffer.from(b);
  return x.length===y.length && timingSafeEqual(x,y);
}
export function init(){
  process.umask(0o077);
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  if (!fs.existsSync(uidFile)) {
    if (fs.existsSync(stateFile) || fs.existsSync(configFile) || fs.existsSync(credentialFile))
      throw Error('Identität fehlt. Datenverzeichnis aus Sicherung wiederherstellen.');
    atomic(uidFile,JSON.stringify({uid:randomBytes(6).toString('hex').toUpperCase(),token:randomBytes(32).toString('hex')}));
  }
  if (!fs.existsSync(credentialFile))
    atomic(credentialFile,JSON.stringify({admin:randomBytes(16).toString('hex'),homee:randomBytes(10).toString('hex')},null,2));
  if (!fs.existsSync(configFile)) save({ip:'',key:'',zone:true,abfrageintervall:false});
  const config=read(configFile), creds=read(credentialFile), identity=read(uidFile);
  if (![creds.admin,creds.homee,identity.token,identity.uid].every(s=>typeof s==='string' && s.length>=10))
    throw Error('Zugangsdaten oder Identität unvollständig');
  if (config.ip && !localIp(config.ip)) throw Error('Ungültige lokale Hue-IP');
  return {config,creds,identity};
}
