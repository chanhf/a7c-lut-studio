import fs from 'fs'; import path from 'path'; import crypto from 'crypto';
const dir = process.argv[2];
const www = process.argv[3];
const defs = [
  ['v5-all18', '内置优化 V5 · 18 Look 合集', '18 个 Look 合并为一个 ZVLOOK01 包，适合一次导入整套风格', 'packs/zvlook-v5-all18.bin', ['合集','18 Look']],
  ['01-zv1m2-fl', 'ZV-1M2 FL', 'ZV-1M2 胶片 FL', 'packs/01-zv1m2-fl.bin', ['ZV-1M2']],
  ['02-sony-fl2w', 'Sony FL2W', 'Sony FL2W（含 405 网格）', 'packs/02-sony-fl2w.bin', ['Sony','网格']],
  ['03-sony-fl3w', 'Sony FL3W', 'Sony FL3W（含 405 网格）', 'packs/03-sony-fl3w.bin', ['Sony','网格']],
  ['04-zv1m2-in', 'ZV-1M2 IN', 'ZV-1M2 IN 胶片感', 'packs/04-zv1m2-in.bin', ['ZV-1M2']],
  ['05-zv1m2-pt', 'ZV-1M2 PT', 'ZV-1M2 PT 人像风格（含网格）', 'packs/05-zv1m2-pt.bin', ['ZV-1M2','人像']],
  ['06-fuji-provia', '富士 Pro（标准）', '富士 Provia 标准色彩', 'packs/06-fuji-provia.bin', ['富士','胶片']],
  ['07-fuji-cc', '富士 CC', '富士 Classic Chrome（含网格）', 'packs/07-fuji-cc.bin', ['富士','胶片']],
  ['08-fuji-nc', '富士 NC', '富士 Classic Neg（含网格）', 'packs/08-fuji-nc.bin', ['富士','胶片']],
  ['09-fuji-reala', '富士 RA', '富士 Reala Ace（含网格）', 'packs/09-fuji-reala.bin', ['富士','胶片']],
  ['10-fuji-nn', '富士 NN', '富士 Nostalgic Neg（含网格）', 'packs/10-fuji-nn.bin', ['富士','胶片']],
  ['11-fuji-acros', '富士 AC（黑白）', '富士 Acros 黑白（含网格）', 'packs/11-fuji-acros.bin', ['富士','黑白']],
  ['12-ricoh-gr-pos', 'GR 正片', '理光 GR 正片风格（含网格）', 'packs/12-ricoh-gr-pos.bin', ['理光','胶片']],
  ['13-ricoh-gr-neg', 'GR 负片', '理光 GR 负片风格（含网格）', 'packs/13-ricoh-gr-neg.bin', ['理光','胶片']],
  ['14-leica-m9-standard', '徕卡 M9', '徕卡 M9 标准色彩（含网格）', 'packs/14-leica-m9-standard.bin', ['徕卡']],
  ['15-kodak-portra-400', '柯达 Portra 400', '柯达 Portra 400 人像负片（含网格）', 'packs/15-kodak-portra-400.bin', ['柯达','人像']],
  ['16-kodak-gold-200', '柯达 Gold 200', '柯达 Gold 200 暖调负片（含网格）', 'packs/16-kodak-gold-200.bin', ['柯达','胶片']],
  ['17-kodak-2383', '柯达 2383', '柯达 2383 电影正片（含网格）', 'packs/17-kodak-2383.bin', ['柯达','电影']],
  ['18-cinestill-800t', 'CineStill 800T', 'CineStill 800T 夜景电影卷（含网格）', 'packs/18-cinestill-800t.bin', ['CineStill','电影']],
];
const { parseZvlook } = await import('file:///' + www.replace(/\\/g,'/') + '/js/core/zvlook.js');
const packs = defs.map(([name,title,description,file,tags]) => {
  const b = new Uint8Array(fs.readFileSync(path.join(dir, file)));
  const d = parseZvlook(b);
  return { name, title, description, author: 'chanhf / 郑星星', file, size: b.length, sha256: crypto.createHash('sha256').update(b).digest('hex'), tags, looks: d.count };
});
const out = {
  name: 'A7C LUT 滤镜库',
  description: '内置优化 V5 的 18 条滤镜（整包 + 单条包），可直接从 App 在线导入，也可传到相机 ZVC',
  updated: '2026-12-26',
  packs: packs.map(({looks, ...p}) => p)
};
fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(out, null, 2) + '\n');
console.log('wrote', path.join(dir, 'index.json'), 'packs', out.packs.length);
for (const p of packs) console.log(p.name, p.size, p.sha256.slice(0,12), p.looks+' looks');
