import {createServer} from 'node:net';
import {createSocket} from 'node:dgram';
import {once} from 'node:events';

// Bind inside the same network namespace as homee. No connections to LAN peers.
export async function checkHomeePorts() {
  for (const [protocol,port] of [['TCP',7681],['UDP',15263]]) {
    const tcp=protocol==='TCP';
    const socket=tcp?createServer(c=>c.destroy()):createSocket('udp4');
    try {
      const ready=once(socket,'listening');
      if(tcp) socket.listen(port,'0.0.0.0');
      else socket.bind(port,'0.0.0.0');
      await ready;
    } catch (error) {
      throw new Error('homee '+protocol+'-Port '+port+(error.code==='EADDRINUSE'?' ist belegt':' nicht verfügbar ('+error.code+')'));
    } finally {
      try { socket.close() } catch {}
    }
  }
}
