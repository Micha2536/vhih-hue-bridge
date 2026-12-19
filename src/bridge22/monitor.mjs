

// Only the parent process reads these snapshots. No log files or config keys.
export function createMonitor() {
  const started=Date.now(), history=[], sockets=new Set();
  let model, lastHue=null, hue='waiting', issue='', changes=false, seq=0;
  let index=new Map(), attrIndex=new Map();
  function record(direction,text,id,attr,value,type) {
    const row=index.get(id);
    const a=attrIndex.get(attr);
    history.unshift({seq:++seq,time:Date.now(),direction,text,id,attr,value,
      name:row && row.node.name,type:type??a?.type,unit:a && a.unit});
    if (history.length>300) history.pop();
  }
  function read(){lastHue=Date.now()}
  function success(){
    if (hue==='error') record('system','Hue antwortet wieder');
    lastHue=Date.now();
    hue='ok';
  }
  function failure(stage,error) {
    // Limit error details to known diagnostics. Never forward HTTP bodies or request headers.
    const msg=String(error.message||'');
    const known=/^(Attributkonflikt|Abweich|Doppel|ID |Geänderte Hue|Sensor-Dienst|Ungültige oder|Unbekanntes zusätzliches|Profilkonflikt|Weitere NodeFile|Keine bekannten|Gruppendienst fehlt|Dienst fehlt|Unklare Erst|Leeres Gerät|Unbekannter Speicherstand|Speicherstand)/;
    const desc=known.test(msg)?msg.slice(0,200):error.code==='EACCES'?'Fehlende Dateirechte':
      msg.includes('JSON')?'Ungültige JSON-Antwort oder Datei':(msg.match(/HTTP \d{3}|ECONNREFUSED|ETIMEDOUT|ECONNRESET|EHOSTUNREACH|Timeout/)||[])[0]||'Details im Dienstprotokoll';
    const reason=stage+' · '+desc;
    if (stage==='Start') issue=reason;
    if (stage==='Hue-Verbindung') hue='error';
    record('error',reason);
  }
  function ready(next){
    model=next;

    issue='';
    index=new Map(model.entries.map(row=>[row.node.id,row]));
    attrIndex=new Map();
    for (const {node} of model.entries) for (const a of node.attributes) attrIndex.set(a.id,a);
    record('system','Bestand geladen · '+index.size+' Geräte · '+attrIndex.size+' Attribute');
  }
  function socket(ws) {
    if(ws.isHomeeTool){
      record('system','homee-tool.de verbunden');
      ws.once('close',()=>record('system','homee-tool.de getrennt'));
      return;
    }
    sockets.add(ws);
    record('system','homee-WebSocket verbunden');
    ws.once('close',()=>{sockets.delete(ws);record('system','homee-WebSocket getrennt')});
  }
  function changed(){
    if (!changes) record('system','Hue-Bestand geändert. Beim nächsten Start prüfen.');
    changes=true;
  }
  function report(command,id,attr,value,type) {
    if(command==='Panel → Hue') record('panel','Von Hue angenommen',id,attr,value,type);
    if(command==='Panel-Fehler') record('error','Panel-Befehl fehlgeschlagen',id);
    if(command==='homee → Hue') record('out','Befehl',id,attr,value);
    if(command==='Hue akzeptiert'){
      const a=attrIndex.get(id);
      record('ack','Von Hue angenommen',a && a.node_id,id);
    }
  }
  function update(data,source) {
    const a=data.attribute;
    const id=a?a.node_id:data.node.id;
    const local=source==='local';
    const sent=sockets.size>0;
    record(local?'system':sent?'in':'hue',local?'Lokale Rückmeldung':!sent?'Kein homee-Client':
      source==='sync'?'Abgleich':a?'Wert':'Erreichbarkeit',id,a && a.id,a?a.current_value:data.node.state);
  }
  function snapshot(view) {
    const problems=[];
    if(issue) problems.push(issue);
    if(changes) problems.push('Hue meldet eine Bestandsänderung. Beim nächsten Start abgleichen.');
    if(hue==='error') problems.push('Der Ereignisabruf wird erneut versucht.');
    if(model && !sockets.size) problems.push('Kein offener homee-WebSocket.');
    const devices=[];
    for (const {node,kind,missing,rid,pins} of index.values()) {
      if(missing) problems.push('#'+node.id+' '+node.name+' · reserviert, im Abruf nicht enthalten');
      else if(node.state===2) problems.push('#'+node.id+' '+node.name+' · als unerreichbar gemeldet');
      for(const a of node.attributes) if(a.current_value==null)
        problems.push('#'+a.id+' '+node.name+' · kein aktueller Wert');
      if(view==='devices') devices.push({id:node.id,name:node.name,profile:node.profile,kind,rid,pins,
        controls:missing||node.state===2?undefined:model.controls?.get(node.id),
        status:missing?'missing':node.state===2?'offline':'present',
        attrs:node.attributes.map(a=>({id:a.id,name:a.name,type:a.type,unit:a.unit,instance:a.instance,
          value:a.current_value,target:a.target_value,editable:a.editable,min:a.minimum,max:a.maximum}))});
    }
    const result={started,now:Date.now(),uptime:Math.floor(process.uptime()),lastHue,hue,
      clients:sockets.size,ready:Boolean(model),count:index.size,attributes:attrIndex.size,problems};
    if(view==='devices') result.devices=devices;
    if(view==='events') result.events=history.slice();
    return result;
  }
  return {read,ready,success,failure,changed,record,report,update,socket,snapshot};
}
