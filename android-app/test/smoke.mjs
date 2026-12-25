import fs from 'node:fs';
import path from 'node:path';
import { parseZvlook } from '../app/src/main/assets/www/js/core/zvlook.js';
import { renderLookPixels, stockLook } from '../app/src/main/assets/www/js/core/renderer.js';
const root = process.env.APP_ROOT;
const bytes = new Uint8Array(fs.readFileSync(path.join(root,'test','default-18.bin')));
const pack = parseZvlook(bytes);
console.log('version', pack.version, 'count', pack.count, 'size', pack.size);
console.log(pack.entries.slice(0,5).map(e=>`${e.slot}:${e.name}(${e.code}) grid=${e.gridEnabled} v2=${e.isV2}`).join('\n'));
const look = pack.entries[0];
console.log('look0 defaults', look.defaults, 'matrix', look.matrix, 'coef8', look.coef8, 'gamma0..3', look.gamma96.slice(0,4));
const w=64,h=48;
const src=new Uint8ClampedArray(w*h*4);
for(let i=0;i<w*h;i++){ src[i*4]=(i*37)%256; src[i*4+1]=(i*73)%256; src[i*4+2]=(i*113)%256; src[i*4+3]=255; }
console.time('render64x48'); const out=renderLookPixels(src,w,h,look,1.0); console.timeEnd('render64x48');
let changed=0; for(let i=0;i<src.length;i++) if(src[i]!==out[i]) changed++;
console.log('changed', changed, 'firstPx in/out', Array.from(src.slice(0,4)), Array.from(out.slice(0,4)));
console.time('render480x360'); const big=new Uint8ClampedArray(480*360*4); big.fill(128); const bout=renderLookPixels(big,480,360,look,1.0); console.timeEnd('render480x360'); console.log('big out', Array.from(bout.slice(0,4)));
