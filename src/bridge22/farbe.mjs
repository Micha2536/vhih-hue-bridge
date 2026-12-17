// Koeffizienten aus test14. Schwarz hat keine definierte xy-Koordinate.
export function rgbtoxy(rgb) {
  const [r,g,b] = [16,8,0].map(shift => ((rgb >> shift) & 255) / 255)
    .map(v => v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92);
  const x = r*0.649926 + g*0.103455 + b*0.197109;
  const y = r*0.234327 + g*0.743075 + b*0.022598;
  const z = g*0.053077 + b*1.035763;
  return x+y+z > 0 ? {x:x/(x+y+z), y:y/(x+y+z)} : null;
}

export function xytorgb({x,y}) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || y<=0 || x<0 || x+y>1.001) return;
  const X=x/y, Z=(1-x-y)/y;
  const channels = [X*1.612-0.203-Z*0.302, -X*0.509+1.412+Z*0.066, X*0.026-0.072+Z*0.962]
    .map(v => v<=0.0031308 ? 12.92*v : 1.055*v**(1/2.4)-0.055);
  const scale = Math.max(1,...channels);
  return channels.reduce((n,v) => n*256+Math.round(255*Math.max(0,v)/scale),0);
}
