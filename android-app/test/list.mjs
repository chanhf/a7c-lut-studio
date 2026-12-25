import fs from 'node:fs'; import path from 'node:path';
import { parseZvlook } from '../app/src/main/assets/www/js/core/zvlook.js';
const pack = parseZvlook(new Uint8Array(fs.readFileSync(path.join(process.env.APP_ROOT,'test','default-18.bin'))));
for (const e of pack.entries) console.log(e.slot, e.code, JSON.stringify(e.id), JSON.stringify(e.name), 'grid', e.gridEnabled, 'def', JSON.stringify(e.defaults));
