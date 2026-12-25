import fs from 'node:fs';
import path from 'node:path';
import { parseZvlook } from '../app/src/main/assets/www/js/core/zvlook.js';
import { renderLookPixels } from '../app/src/main/assets/www/js/core/renderer.js';
const root = process.env.APP_ROOT;
const pack = parseZvlook(new Uint8Array(fs.readFileSync(path.join(root,'test','default-18.bin'))));
const colors = [[128,128,128],[255,0,0],[0,255,0],[0,0,255],[64,128,192],[240,220,180],[20,30,40],[200,60,120]];
for (const idx of [0,1,3,8,17]) {
  const look = pack.entries[idx];
  const src = new Uint8ClampedArray(colors.length*4);
  colors.forEach((c,i)=>{src.set([...c,255], i*4)});
  const out = renderLookPixels(src, colors.length, 1, look, 1.0);
  const pairs = colors.map((c,i)=>`${c.join(',')}→${out[i*4]},${out[i*4+1]},${out[i*4+2]}`);
  console.log(`#${look.slot} ${look.name} grid=${look.gridEnabled} :: ${pairs.join(' | ')}`);
  const half = renderLookPixels(src, colors.length, 1, look, 0.5);
  console.log('  half', colors.map((c,i)=>`${half[i*4]},${half[i*4+1]},${half[i*4+2]}`).join(' | '));
}
