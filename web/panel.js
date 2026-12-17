'use strict';
const $=id=>document.getElementById(id);

const serviceButtons=[...document.querySelectorAll('[data-action]')];
const fields=['zone','abfrageintervall'];
const labels={active:'Dienst aktiv',inactive:'Dienst gestoppt',activating:'Startet …',deactivating:'Stoppt …',failed:'Dienstfehler',reloading:'Lädt …',unknown:'Status unbekannt'};
let config=null, busy=false, reading=false, dirty=false, editBase='', online=false, pending=false;
let noticeTimer, revision=0;
function notify(message,warn=false){
  clearTimeout(noticeTimer);
  $('alert').hidden=!message;
  $('alert').textContent=message;
  $('alert').classList.toggle('warn',warn);
  if(!warn) noticeTimer=setTimeout(()=>{$('alert').hidden=true},6000);
}
function showState(state){
  $('state').dataset.state=state;
  $('stateText').textContent=labels[state]||labels.unknown;
}
function controls(){
  const blocked=busy||!online||!config;
  $('reload').disabled=busy||reading;
  $('ip').disabled=!config;
  $('ip').readOnly=busy;
  $('save').disabled=blocked||!dirty;
  $('reset').disabled=busy;
  $('pair').disabled=blocked||dirty||!config?.ip;
  fields.forEach(id=>$(id).disabled=blocked);
  const state=config?.state;
  serviceButtons.forEach(b=>{
    const action=b.dataset.action;
    b.disabled=blocked||!config?.paired||['activating','deactivating','reloading'].includes(state)
      ||(action==='start'&&state==='active')||(action==='stop'&&state==='inactive');
  });
}
function render(data){
  config={...config,...data};
  online=true;
  showState(config.state);
  $('setup').hidden=!!config.paired;
  $('setup').textContent=!config.ip?'1 · Speichere unten die IP-Adresse deiner Hue Bridge.':'2 · Drücke die Link-Taste und wähle „Koppeln“. Starte danach den Bridge-Dienst.';
  $('heroIp').textContent=config.ip;
  if(!dirty && document.activeElement!==$('ip')) $('ip').value=config.ip;
  fields.forEach(id=>$(id).checked=config[id]);
  $('keyText').textContent=config.paired?'Schlüssel gespeichert':'Kein Schlüssel gespeichert';
  $('keyText').classList.toggle('ok',config.paired);
  $('pair').querySelector('span').textContent=config.paired?'Neu koppeln':'Koppeln';
  $('syncText').textContent='Stand '+new Date().toLocaleTimeString('de-DE');
  $('hint').textContent=pending?'Zum Übernehmen den Dienst starten oder neu starten.':'Geänderte Einstellungen gelten nach dem Neustart des Dienstes.';
  controls();
}

async function request(payload){
  const abort=new AbortController();
  const timer=setTimeout(()=>abort.abort(),payload?30000:8000);
  try{
    const options={cache:'no-store',signal:abort.signal,redirect:'error'};
    if(payload) Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json','X-Hue-Panel':'1'},body:JSON.stringify(payload)});
    const r=await fetch('/api/config',options);
    if(!r.headers.get('content-type')?.includes('application/json')) throw Error('Panel nicht erreichbar. Bitte Anmeldung prüfen.');
    const data=await r.json();
    if(!r.ok||data.error) throw Error(data.error||'Serverfehler '+r.status);
    return data;
  }catch(e){
    if(e.name==='AbortError') throw Error('Zeitüberschreitung. Bitte den aktuellen Stand prüfen.');
    if(e instanceof TypeError || e instanceof SyntaxError) throw Error('Keine gültige Antwort vom Pi.');
    throw e;
  }finally{clearTimeout(timer)}
}
async function refresh(){
  if(reading||busy||document.hidden||$('dialog').open) return;
  const stamp=revision;
  reading=true; controls();
  try{
    const data=await request();
    if(stamp!==revision) return;
    if(!online) notify('');
    render(data);
  }catch(e){
    if(stamp!==revision) return;
    online=false;
    showState('unknown');
    $('syncText').textContent='Kein Abgleich';
    notify(e.message,true);
  }finally{reading=false;controls()}
}
function ask(title,body,ok){
  const dialog=$('dialog');
  $('title').textContent=title;
  $('question').textContent=body;
  $('yes').textContent=ok;
  dialog.returnValue='no';
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>resolve(dialog.returnValue==='yes'),{once:true});
    dialog.showModal();
  });
}
async function run(payload){
  if(busy||!online) return;
  revision++;
  busy=true; controls();
  const action=payload.action;
  $('syncText').textContent='Bitte warten …';
  try{
    const data=await request(payload);
    if(action==='save'||action==='pair'){
      pending=true;
      if(payload.field==='ip'){
        dirty=false;
        $('dirty').hidden=true;
        $('ip').value=data.ip;
        editBase=data.ip;
      }
    }else if(action==='restart'||action==='start') pending=false;
    render(data);
    if (["start","restart","stop"].includes(action)) document.dispatchEvent(new Event("hue-service-change"));
    notify(({save:'Einstellung gespeichert. Dienst neu starten, um sie zu übernehmen.',pair:'Schlüssel gespeichert. Jetzt den Dienst starten oder neu starten.',start:'Startbefehl ausgeführt.',stop:'Stoppbefehl ausgeführt.',restart:'Neustart angefordert.'})[action]);
  }catch(e){
    fields.forEach(id=>$(id).checked=config[id]);
    $('syncText').textContent='Aktion fehlgeschlagen';
    notify(e.message,true);
  }finally{busy=false;controls();setTimeout(refresh,1200)}
}
$('ip').onfocus=()=>{if(!dirty) editBase=$('ip').value};
$('ip').oninput=()=>{
  dirty=$('ip').value.trim()!==config.ip;
  $('dirty').hidden=!dirty;
  $('ip').setCustomValidity('');
  controls();
};
$('reset').onclick=()=>{
  $('ip').value=config.ip;
  editBase=config.ip;
  $('ip').oninput();
};
$('address').onsubmit=async e=>{
  e.preventDefault();
  if(!dirty||busy||!online)return;
  const ip=$('ip').value.trim();
  if(!/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)||!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)||ip.split('.').some(p=>+p>255||String(+p)!==p)){
    $('ip').setCustomValidity('Bitte eine private IPv4-Adresse eingeben.');
    $('ip').reportValidity();
    return;
  }
  if(await ask('IP-Adresse speichern?', 'Der Dienst verwendet nach dem Neustart '+ip+'. Eine bereits gekoppelte Bridge wird anhand ihres Zertifikats geprüft. Nur die Adresse deiner Hue Bridge verwenden.', 'Speichern'))
    run({action:'save',field:'ip',value:ip,previous:editBase});
};
fields.forEach(id=>$(id).onchange=()=>run({action:'save',field:id,value:$(id).checked,previous:config[id]}));
$('pair').onclick=async()=>{
  const ip=config.ip;
  if(await ask('Hue Bridge koppeln','Drücke die runde Taste auf der Bridge ('+ip+'). Klicke dann innerhalb von 20 Sekunden auf „Jetzt koppeln“. Der bisherige Schlüssel wird erst bei Erfolg ersetzt.','Jetzt koppeln'))
    run({action:'pair',ip});
};
serviceButtons.forEach(btn=>btn.onclick=async()=>{
  const action=btn.dataset.action;
  if(action==='start'||await ask(action==='stop'?'Dienst stoppen?':'Dienst neu starten?',action==='stop'?'homee kann Hue-Geräte erst wieder erreichen, wenn du den Dienst startest.':'Die Verbindung zu homee wird kurz unterbrochen. Gespeicherte Einstellungen werden neu geladen.',btn.textContent.trim()))
    run({action});
});
$('reload').onclick=refresh;
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
setInterval(refresh,15000);
refresh();
