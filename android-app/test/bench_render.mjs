import fs from 'fs';
const base = process.argv[2];
const { parseZvlook } = await import('file:///' + base.replace(/\\/g,'/') + '/js/core/zvlook.js');
const { renderLinearPixels } = await import('file:///' + base.replace(/\\/g,'/') + '/js/core/renderer.js');
const packBytes = new Uint8Array(fs.readFileSync(base + '/assets/default-18.bin'));
const data = parseZvlook(packBytes);
const look = data.entries[0];
const buf = fs.readFileSync(base + '/assets/monitor.raw');
const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
const sw = dv.getUint32(8,true), sh = dv.getUint32(12,true);
const i16 = new Int16Array(buf.buffer, buf.byteOffset+20, sw*sh*3);
const baseLin = new Float32Array(sw*sh*3);
for (let i=0;i<baseLin.length;i++) baseLin[i]=i16[i]/16383;
for (const [w,h] of [[480,321],[960,642],[1280,856],[1920,1285],[2560,1713],[3840,2160]]) {
  const lin = new Float32Array(w*h*3);
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const sx = Math.min(sw-1, Math.floor(x*sw/w)), sy = Math.min(sh-1, Math.floor(y*sh/h));
    const si=(sy*sw+sx)*3, di=(y*w+x)*3;
    lin[di]=baseLin[si]; lin[di+1]=baseLin[si+1]; lin[di+2]=baseLin[si+2];
  }
  const t0=performance.now();
  renderLinearPixels(lin,w,h,look,1.0,{grid:true});
  const dt=performance.now()-t0;
  console.log(`${w}x${h} (${(w*h/1e6).toFixed(2)}MP): ${dt.toFixed(0)} ms`);
}
