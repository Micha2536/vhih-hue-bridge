import dgram from 'node:dgram';
export function discover(alias){
  const server=dgram.createSocket('udp4');
  server.on('error',e=>console.error('Discovery',e.code));
  server.on('message',(msg,peer)=>{
    if (msg.toString().toUpperCase()===alias.toUpperCase())
      server.send(Buffer.from('initialized:'+alias+':'+alias+':homee'),peer.port,peer.address);
  });
  server.bind(15263);
}
