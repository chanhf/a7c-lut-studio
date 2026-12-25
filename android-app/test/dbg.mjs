import fs from 'node:fs'; import path from 'node:path';
import { parseZvlook } from '../app/src/main/assets/www/js/core/zvlook.js';
import { __debugRenderPixel } from '../app/src/main/assets/www/js/core/renderer.js';
const pack = parseZvlook(new Uint8Array(fs.readFileSync(path.join(process.env.APP_ROOT,'test','default-18.bin'))));
const d = __debugRenderPixel([255,0,0], pack.entries[3], 1.0);
console.log(JSON.stringify({li:d.li, base:d.base, mat:d.mat, coef:d.coef, gamma0:d.gamma.slice(0,4), gammaLast:d.gamma.slice(-3), gm:d.gm, lum:d.lum, rg:d.rg, bg:d.bg, cr:d.cr, cb:d.cb, chr:d.chr}, null, 1));
