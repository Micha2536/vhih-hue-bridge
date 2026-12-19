'use strict';
(()=>{
const el=id=>document.getElementById(id);

el('portCheck').href='http://'+location.hostname+':7681/vhih-check';
const names={light:'Licht',room:'Raum',zone:'Zone',device:'Sensor / Taster',relative_rotary:'Drehregler'};
const labels={1:'Ein/Aus',2:'Dimmen',5:'Temperatur',8:'Batterie',11:'Helligkeit',23:'Farbe',25:'Bewegung',40:'Taste',42:'Farbtemperatur',177:'Identifikation'};
const directions={panel:'Panel → Hue',in:'Hue → homee',out:'homee → Hue',ack:'Hue bestätigt',hue:'Hue ohne Client',system:'System',error:'Fehler'};
const states={present:'Im Bestand',missing:'Fehlt im Abruf',offline:'Unerreichbar'};
const time=ts=>new Date(ts).toLocaleTimeString('de-DE',{hour12:false});
const date=ts=>new Date(ts).toLocaleString('de-DE');
let active='settings',paused=false,sequence=0,devices=[],events=[],last=null,timer;
const buttons=Array.from(document.querySelectorAll('[data-view]'));
function field(tag,text,cls){
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  node.textContent=text==null?'':text;
  return node;
}
function value(a){
  const v=a.value;
  if(v==null)return '–';
  if(a.type===1)return v?'Ein':'Aus';
  if(a.type===25)return v?'Bewegung':'Keine Bewegung';
  if(a.type===23)return '#'+Number(v).toString(16).padStart(6,'0').toUpperCase();
  if(a.type===40)return v===1?'Gedrückt':'Losgelassen';
  const unit=({2:'%',5:'°C',8:'%',11:'Hue-Rohwert',42:'Mirek'})[a.type]||a.unit||'';
  return Number(v).toLocaleString('de-DE',{maximumFractionDigits:2})+(unit?' '+unit:'');
}
function elapsed(sec){
  const n=Math.max(0,Math.floor(sec));
  return (n>=86400?Math.floor(n/86400)+' T ':'')+[Math.floor(n/3600)%24,Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,'0')).join(':');
}
function tick(){
  el('uptime').textContent=last?elapsed(last.uptime+(performance.now()-last.received)/1000):'–';
}
function setStatus(id,text,state){
  el(id).textContent=text;
  el(id).dataset.ok=state;
}
function status(s){
  last=s?{...s,received:performance.now()}:null;
  tick();
  setStatus('hueState',s?({ok:'Verbunden',error:'Gestört',waiting:'Prüfung läuft'})[s.hue]:'Unbekannt',!s||s.hue==='waiting'?'wait':s.hue==='ok'?'yes':'no');
  setStatus('homeeState',s?(s.clients?'Verbunden':s.ready?'Getrennt':'Wartet'):'Unbekannt',!s||!s.ready?'wait':s.clients?'yes':'no');
  el('lastHue').textContent=s?.lastHue?(new Date(s.now).toDateString()===new Date(s.lastHue).toDateString()?time(s.lastHue):date(s.lastHue)):'–';
  el('nodeCount').textContent=s?.ready?s.count:'';
  el('warnCount').textContent=s?.problems.length||'';
  el('unavailable').hidden=!!s || !config?.paired || config.state==='inactive';
  el('download').disabled=!s?.ready;

  if(active==='status'){
    el('diagSummary').textContent=!s?'Keine Verbindung zum Dienst.':(s.ready?s.count+' Geräte · '+s.attributes+' Attribute':'Bestand noch nicht geladen')+' · Start '+date(s.started);
    el('issues').replaceChildren(...(s?(s.problems.length?s.problems:['Keine Auffälligkeiten im aktuellen Bestand.']):[]).map(x=>field('div',x,'issue')));
  }
}
function deviceControls(card,d){
  const c=d.controls||{};
  const types=[1,2,42,23].filter(t=>c[t]);
  const signature=JSON.stringify([d.rid,d.name,...types.map(t=>[t,c[t].min,c[t].max])]);
  if(card.signature!==signature){
    card.signature=signature;
    const toolbar=field('div','','lamp-controls');
    const note=field('small','','command-note');
    note.setAttribute('role','status');
    const inputs=[];
    const toggle=field('span','','value');
    const render=()=>{
      for(const {input,type,display} of inputs){
        if(input.editing)continue;
        const v=card.device.controls[type].value;
        if(type===1)input.checked=!!v;
        else if(type===23)input.value=value({type,value:v??0xffffff});
        else input.value=v??(Number(input.min)+Number(input.max))/2;
        display(v);
      }
    };
    async function submit(type,v){
      if(card.signature!==signature||card.pending)return;
      const nodeId=d.id,rid=d.rid;
      card.pending=true;
      for(const {input} of inputs)input.disabled=true;
      note.textContent='Wird gesendet …';
      note.classList.remove('failed');
      let accepted=false;
      try{
        if(type===23&&!v)throw Error('Für Schwarz bitte ausschalten.');
        const response=await fetch('/api/control',{method:'POST',redirect:'error',
          headers:{'X-Hue-Panel':'1','Content-Type':'application/json'},
          body:JSON.stringify({nodeId,rid,type,value:v})});
        const result=await response.json();
        if(!response.ok||!result.ok)throw Error(result.error||'Befehl fehlgeschlagen');
        accepted=true;
        note.textContent='Von Hue angenommen';
        setTimeout(()=>{if(!card.pending&&!note.classList.contains('failed'))note.textContent=''},2600);
      }catch(err){
        note.textContent=err.message||'Keine Antwort von der Bridge';
        note.classList.add('failed');
      }finally{
        card.pending=false;
        for(const {input} of inputs)input.disabled=false;
        if(card.signature===signature){
          if(accepted)card.cache=null;
          else render();
        }
        setTimeout(()=>{if(active==='devices')load()},450);
      }
    }
    for(const type of types){
      const input=field('input');
      input.setAttribute('aria-label',d.name+' · '+labels[type]);
      const output=field('b');
      const display=v=>{output.textContent=v==null?'–':type===42?Math.round(1000000/v)+' K':value({type,value:v})};
      inputs.push({type,input,display});
      if(type===1){
        input.type='checkbox';
        input.setAttribute('role','switch');
        input.onclick=e=>e.stopPropagation();
        toggle.append(input);
      }else{
        const label=field('label','','lamp-'+type);
        const title=field('span',labels[type]);
        title.append(output);
        input.type=type===23?'color':'range';
        if(type!==23){
          input.min=c[type].min;input.max=c[type].max;input.step=1;
        }
        label.append(title,input);toolbar.append(label);
      }
      const read=()=>type===1?Number(input.checked):type===23?parseInt(input.value.slice(1),16):Number(input.value);
      input.oninput=()=>{input.editing=true;display(read())};
      input.onpointerdown=()=>{if(input.type==='range')input.editing=true};
      input.onpointercancel=()=>{input.editing=false};
      input.onpointerup=()=>{input.editing=false};
      input.onchange=()=>{input.editing=false;submit(type,read())};
      input.onblur=()=>{if(input.editing){input.editing=false;if(!card.pending&&card.signature===signature)render()}};
    }
    card.ui={toolbar,note,toggle,render};
    card.children[1].replaceChildren(toolbar);
    if(toolbar.children.length)card.children[1].append(field('small','Dimmen, Farbe und Farbtemperatur schalten das Licht ein.'));
    card.children[1].hidden=!toolbar.children.length;
  }
  card.device=d;
  if(!card.pending)card.ui.render();
  return card.ui;
}
function drawDevices(){
  const q=el('deviceSearch').value.toLowerCase().trim(), filter=el('deviceFilter').value;
  const list=el('deviceList');
  const results=devices.filter(d=>(!filter||(filter==='problem'?d.status!=='present':d.kind===filter))&&
    [d.name,d.id,d.rid,...Object.values(d.pins),...d.attrs.flatMap(a=>[a.id,a.name,labels[a.type]])].join(' ').toLowerCase().includes(q));
  el('deviceCount').textContent=results.length+' von '+devices.length+' Geräten · '+results.reduce((n,d)=>n+d.attrs.length,0)+' Attribute';
  const keep=new Set();
  for(const d of results){
    const key='dev'+d.id;
    let card=el(key);
    keep.add(key);
    if(!card){
      card=field('details','','dev');card.id=key;
      card.append(field('summary'),field('div','','lamp-panel'),field('div','','detail'));list.append(card);
    }
    const hash=JSON.stringify(d);
    if(hash===card.cache)continue;
    card.cache=hash;
    const label=field('div','','label');
    label.append(field('strong',d.name),field('small',names[d.kind]+' · '+d.attrs.length+' Attribute'));
    const ui=deviceControls(card,d);
    label.append(ui.note);
    const summary=card.firstChild;
    const current=d.controls?.[1]?ui.toggle:field('span',d.status==='present'&&d.attrs.length?value(d.attrs[0]):'–','value');
    if(!summary.childNodes.length)summary.append(field('span','#'+d.id,'num'),label,field('span'),current);
    else summary.children[1].replaceWith(label);
    summary.children[2].replaceWith(field('span',states[d.status],'state '+d.status));
    if(summary.lastChild!==current)summary.lastChild.replaceWith(current);
    const body=card.lastChild;
    body.replaceChildren(field('small','Profil '+d.profile+' · Hue-ID '+(d.rid||'offen')));
    for(const a of d.attrs){
      const row=field('div','','attr');
      const info=field('div',a.name||labels[a.type]||'Attribut');
      info.append(field('small','#'+a.id+' · Typ '+a.type+' · Instanz '+a.instance+(a.min!=null?' · Bereich '+a.min+' bis '+a.max:'')+(a.editable?' · steuerbar':'')));
      if(d.pins[a.id])info.append(field('small','Dienst '+d.pins[a.id]));
      if(a.target!==a.value)info.append(field('small','Sollwert '+value({...a,value:a.target})));
      row.append(info,field('b',value(a)));body.append(row);
    }
  }
  for(const child of [...list.children])if(!keep.has(child.id))child.remove();
  results.forEach((d,i)=>{const card=el('dev'+d.id);if(list.children[i]!==card)list.insertBefore(card,list.children[i]||null)});
  if(!results.length)list.append(field('p',!last?.ready?'Bestand nicht verfügbar.':'Keine passenden Geräte.','empty'));
}
function drawLog(){
  const q=el('logSearch').value.toLowerCase().trim(), filter=el('logFilter').value;
  const fragment=document.createDocumentFragment();
  for(const e of events){
    const title=[e.name,e.id?'#'+e.id:'',e.attr?'· '+e.attr:''].filter(Boolean).join(' ');
    const text=e.text+(e.type?' · '+(labels[e.type]||'Typ '+e.type):'');
    if((filter&&e.direction!==filter)||![title,text,directions[e.direction]].join(' ').toLowerCase().includes(q))continue;
    const row=field('div','','event');
    const info=field('div',title||text);
    if(title)info.append(field('small',text));
    const t=field('time',time(e.time)); t.title=date(e.time);
    row.append(t,field('b',directions[e.direction],e.direction),info,field('span',e.value==null?'':e.type?value(e):e.value===1?'Erreichbar':'Unerreichbar'));
    fragment.append(row);
  }
  if(!fragment.childNodes.length)fragment.append(field('p','Keine passenden Meldungen.','empty'));
  el('logList').replaceChildren(fragment);
}
async function fetchView(view){
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),5000);
  try{
    const r=await fetch('/api/monitor?view='+view,{headers:{'X-Hue-Panel':'1'},signal:controller.signal,cache:'no-store',redirect:'error'});
    if(!r.ok||!r.headers.get('content-type')?.includes('application/json'))throw Error('Live-Daten fehlen');
    return await r.json();
  }finally{clearTimeout(timeout)}
}
async function load(){
  clearTimeout(timer);
  const stamp=++sequence;
  if(document.hidden)return;
  try{

    const s=await fetchView(active==='settings'||paused?'status':active);
    if(stamp!==sequence)return;
    status(s);
    if(active==='devices'){devices=s.devices;drawDevices()}
    if(active==='events'&&!paused){events=s.events;drawLog()}
  }catch{
    if(stamp!==sequence)return;
    status(null);
    if(active==='devices'){devices=[];drawDevices()}
    if(active==='events'&&!paused){events=[];drawLog()}
  }finally{
    if(stamp===sequence)timer=setTimeout(load,active==='events'&&!paused?2000:active==='settings'?10000:5000);
  }
}
function openView(name){
  active=name;
  for(const button of buttons){
    const selected=button.dataset.view===name;
    el(button.dataset.view).hidden=!selected;
    button.setAttribute('aria-pressed',String(selected));
  }
  el('hint').hidden=name!=='settings';
  paused=false;el('pause').textContent='Pausieren';
  load();
}
buttons.forEach(b=>b.onclick=()=>openView(b.dataset.view));
el('logSearch').oninput=el('logFilter').onchange=drawLog;
el('deviceSearch').oninput=el('deviceFilter').onchange=drawDevices;
el('pause').onclick=()=>{paused=!paused;el('pause').textContent=paused?'Fortsetzen':'Pausieren';load()};
el('download').onclick=async()=>{
  try{
    const data=await fetchView('backup');
    if(data.identity!=='HUEBRIDGE'||!Array.isArray(data.entries)||!data.entries.length)throw Error('Leer');
    const a=field('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    a.download='HUEBRIDGE-22-'+new Date().toISOString().slice(0,19).replace(/:/g,'-')+'.json';
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    el('downloadNote').textContent='Download gestartet · '+data.entries.length+' Geräte';
  }catch{el('downloadNote').textContent='Download fehlgeschlagen. Bitte Dienst prüfen.'}
};
el('reload').addEventListener('click',load);
document.addEventListener('visibilitychange',load);
document.addEventListener('hue-service-change',load);
setInterval(tick,1000);
load();
})();
