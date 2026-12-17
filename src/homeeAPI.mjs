// Adapted from Tobias Graf's homeejs. See NOTICE and LICENSE.
import EventEmitter from 'node:events';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {WebSocketServer,WebSocket} from 'ws';
import {discover} from './discovery.mjs';
import Settings from './settings.mjs';
import {equal} from './storage.mjs';

export default class HomeeAPI extends EventEmitter {
  constructor(homeeID,{identity,creds}) {
    super();
    this.homeeID=homeeID;
    this.uid=identity.uid;
    this.AccessToken=identity.token;
    this.wss=new WebSocketServer({noServer:true,maxPayload:65536});
    this.server=http.createServer((req,res)=>{
      if(req.method!=='POST'||req.url.split('?')[0]!=='/access_token'){
        res.writeHead(404);res.end();return;
      }
      const auth=req.headers.authorization||'';
      const plain=auth.startsWith('Basic ')?Buffer.from(auth.slice(6),'base64').toString():'';
      const hash=createHash('sha512').update(creds.homee).digest('hex');
      if(!equal(plain,'homee:'+creds.homee) && !equal(plain,'homee:'+hash)){
        res.writeHead(401,{'WWW-Authenticate':'Basic realm="homee"'});res.end();return;
      }
      res.writeHead(200,{'Content-Type':'application/x-www-form-urlencoded','Cache-Control':'no-store'});
      res.end('access_token='+this.AccessToken+'&user_id=1&device_id=1&expires=31536000');
    });
    this.server.on('upgrade',(req,socket,head)=>{
      try {
        const url=new URL(req.url,'http://localhost');
        if(url.pathname!=='/connection'||!equal(url.searchParams.get('access_token')||'',this.AccessToken))
          return socket.destroy();
        this.wss.handleUpgrade(req,socket,head,ws=>this.wss.emit('connection',ws,req));
      } catch { socket.destroy(); }
    });
    this.wss.on('connection',ws=>{
      ws.on('error',()=>{});
      ws.on('message',message=>{
        try {this.onWSMessage(message.toString(),ws)}
        catch {console.warn('Unbekannte homee-Nachricht')}
      });
    });
  }
  start(){
    this.server.on('error',err=>{console.error('homee API',err.code);process.exit(1)});
    this.server.listen(7681,'0.0.0.0',()=>discover(this.homeeID));
  }
  send(data) {
    for(const ws of this.wss.clients) if(ws.readyState===WebSocket.OPEN) ws.send(data);
  }
  setNodes(nodes) {
    this.nodes = nodes;
  }

  onWSMessage( message, ws) {

    const parsed = parse(message);

    if ( parsed.method === 'ping') {
      ws.send('pong');
    }
    if ( iequals(parsed.method, 'get') ) {
      if (iequals( parsed.target, 'nodes')) {
        if ( parsed.commands['nodes'] == 0 ) {
          this.emit('GET:nodes', []);
          ws.send(JSON.stringify({'nodes': this.nodes}));
        } else {
          const node=this.nodes.find(n=>n.id===Number(parsed.commands.nodes));
          if(node) ws.send(JSON.stringify({node}));
        }
      }
      if ( parsed.target === 'all') {
        this.emit('GET:all', []);
        ws.send(JSON.stringify( {'all':
        {
          'nodes': this.nodes,
          'users': [
            {
              'id': 1,
              'username': 'homee',
              'forename': 'homee',
              'surname': 'homee',
              'image': '',
              'role': 2,
              'type': 1,
              'email': '',
              'phone': '',
              'added': '27. Jan 2016 13:37:00 (1453898220)',
              'homee_name': '🏠',
              'homee_image': 'profileicon_5_1',
              'access': 1,
              'cube_push_notifications': 1,
              'cube_email_notifications': 0,
              'cube_sms_notifications': 0,
              'node_push_notifications': 1,
              'node_email_notifications': 0,
              'node_sms_notifications': 0,
              'warning_push_notifications': 1,
              'warning_email_notifications': 0,
              'warning_sms_notifications': 0,
              'update_push_notifications': 1,
              'update_email_notifications': 0,
              'update_sms_notifications': 0,
              'api_push_notifications': 0,
              'api_email_notifications': 0,
              'api_sms_notifications': 0}],
          'groups': [],
          'relationships': [],
          'homeegrams': [],
          'settings': new Settings(this.homeeID,this.uid),
          'plans': [],
        },
        } ));
      }
      if ( parsed.target === 'settings') {
        this.emit('GET:settings', []);
        ws.send(JSON.stringify( {'settings':
          new Settings(this.homeeID,this.uid),
        } ));
      }
    }
    if ( parsed.method === 'put' ) {
      if ( parsed.target === 'attributes') {
        if ( parsed.commands['attributes'] === 0) {
          (parsed.parameters['ids'] || '').split(',').forEach((id) => {
            if (id !== '') {
              this.emit('PUT:attributes',
                  id,
                  parsed.commands['nodes'],
                  parsed.parameters['target_value'],
                  parsed);
            }
          });
        } else {
          this.emit('PUT:attributes',
              parsed.commands['attributes'],
              parsed.commands['nodes'],
              parsed.parameters['target_value'],
              parsed);
        }
      }
    }
    if ( parsed.method === 'post' ) {
      if ( parsed.target === 'nodes') {
        const protocol = parsed.parameters['protocol'];
        const check = parsed.parameters['compatibility_check'];
        const version = parsed.parameters['my_version'];
        const startPairing = parsed.parameters['start_pairing'];
        if ( protocol === '21') {
          if ( check === '1') {
            // just echo back what homee wants to hear

            const payload = {
        compatibility_check: {
          compatible: true,
          account: true,
          external_homee_status: "none",
          your_version: true,
          my_version: version.replace(/ /g, '+'),
          my_homeeID: String(this.homeeID),
        },
      };

      // "2.41.3+46ad073c"
            ws.send(JSON.stringify(payload)
              );
          }
          if ( startPairing === '1') {
            // just echo back what homee wants to hear
            ws.send('{' +
              '    "pairing":{' +
              '        "access_token": "' + this.AccessToken + '",' +
              '        "expires": 31536000,' +
              '        "userID": 1,' +
              '        "deviceID": 1' +
              '    }' +
              '}');
          }
        }
      }
    }
    if ( parsed.method === 'delete' ) {
      if ( parsed.target === 'devices') {
        ws.send('{\n' +
          '    "warning": {\n' +
          '        "code": 600,\n' +
          '        "description": "Your device got removed.",\n' +
          '        "message": "You have been logged out.",\n' +
          '        "data": {}\n' +
          '    }\n' +
          '}');
          ws.close(4444, 'DEVICE_DISCONNECT');
      }
    }
  }

}
function iequals(a, b) {
  return typeof a === 'string' && typeof b === 'string'
        ? a.localeCompare(b, undefined, {sensitivity: 'accent'}) === 0
        : a === b;
}

function parse(message) {
  // "put:nodes/1/attributes/1?target_value=1"
  if ( message.indexOf(':') === -1 ) {
    // special commands
    if ( iequals(message, 'ping')) {
      return {method: 'ping', commands: '', target: '', parameters: {}};
    }
  }
  let [method, a] = message.split(':');
  method = method.toLowerCase();
  const [commands, parameters] = a.split('?');
  let c;
  const cmds = {};
  let targetCmd;
  for ( const t of commands.split('/')) {
    if ( isNaN(t) ) {
      c = t.toLowerCase();
      continue;
    }
    cmds[c] = t;
    targetCmd = c.toLowerCase();
    c = '';
  }
  if ( c !== '') {
    targetCmd = c;
    cmds[c.toLowerCase()] = 0;
  }
  if ( !targetCmd ) {
    // in case there are no parameter or anything (like get:nodes)
    targetCmd = commands.toLowerCase();
    cmds[commands.toLowerCase()] = 0;
  }
  const searchParams = new URLSearchParams(parameters);

  const paras = {};
  searchParams.forEach(function(value, key) {
    paras[key.toLowerCase()] = value;
  });
  return {method: method, commands: cmds, target: targetCmd, parameters: paras};
}
