import fs from 'node:fs'; import path from 'node:path';
import { parseZvlook } from '../app/src/main/assets/www/js/core/zvlook.js';
import { renderLinearAsStock, renderLinearPixels } from '../app/src/main/assets/www/js/core/renderer.js';
const root = process.env.APP_ROOT;
const f32 = fs.readFileSync(path.join(root,'test','monitor_linear_480.f32'));
const linear = new Float32Array(f32.buffer, f32.byteOffset, f32.byteLength/4);
const W=480,H=321;
const refStock = fs.readFileSync(path.join(root,'test','stock_rgb.bin'));
const refLook1 = fs.readFileSync(path.join(root,'test','look1_rgb.bin'));
console.time('stock'); const stock = renderLinearAsStock(linear,W,H); console.timeEnd('stock');
console.time('look1'); const look1 = renderLinearPixels(linear,W,H,parseZvlook(new Uint8Array(fs.readFileSync(path.join(root,'test','default-18.bin')))).entries[0],1.0); console.timeEnd('look1');
function cmp(rgba, ref, label){ let maxd=0, diff=0; for(let i=0,j=0;i<rgba.length;i+=4,j+=3){ for(let c=0;c<3;c++){ const d=Math.abs(rgba[i+c]-ref[j+c]); if(d>maxd)maxd=d; if(d>0)diff++; } } console.log(label, 'maxDiff', maxd, 'diffChannels', diff, '/', W*H*3); }
cmp(stock, refStock, 'stock'); cmp(look1, refLook1, 'look1');
