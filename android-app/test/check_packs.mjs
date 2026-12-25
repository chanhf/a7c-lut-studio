import fs from 'fs'; import path from 'path'; import crypto from 'crypto';
const base = process.argv[2];
const dir = process.argv[3];
const { parseZvlook } = await import('file:///' + base.replace(/\\/g,'/') + '/js/core/zvlook.js');
for (const f of fs.readdirSync(dir).filter(x=>x.endsWith('.bin')).sort()) {
  const b = new Uint8Array(fs.readFileSync(path.join(dir,f)));
  const sha = crypto.createHash('sha256').update(b).digest('hex');
  try {
    const d = parseZvlook(b);
    console.log(f, b.length, sha.slice(0,12), 'v'+d.version, d.count, 'looks:', d.entries.map(e=>e.code||e.name).slice(0,3).join(','), d.entries.length>3?'...':'');
  } catch(e) { console.log(f, b.length, 'INVALID', e.message); }
}
