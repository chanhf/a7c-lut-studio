import fs from 'node:fs'; import path from 'node:path';
import { parseZvlook } from '../app/src/main/assets/www/js/core/zvlook.js';
const pack = parseZvlook(new Uint8Array(fs.readFileSync(path.join(process.env.APP_ROOT,'test','default-18.bin'))));
for (const i of [0,3]) { const e=pack.entries[i]; console.log(i+1, e.name, 'coef8', e.coef8, 'matrix', e.matrix, 'gamma first/last', e.gamma96.slice(0,6), e.gamma96.slice(-6), 'len', e.gamma96.length); }
