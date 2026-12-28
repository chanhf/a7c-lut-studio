// 在线滤镜库目录解析单测：jsDelivr packs 地址 -> index.json 候选 + data API fallback
const base = new URL('../app/src/main/assets/www/', import.meta.url);
const lib = await import(new URL('js/core/library.js', base).href);
const url = 'https://cdn.jsdelivr.net/gh/chanhf/zvlook-curves@main/packs/';
const urls = lib.resolveLibraryUrls(url);
if (!urls.includes('https://cdn.jsdelivr.net/gh/chanhf/zvlook-curves@main/packs/index.json')) throw new Error('missing index candidate: ' + urls);
const parts = lib.jsdelivrDirParts(url);
if (!parts || parts.apiUrl !== 'https://data.jsdelivr.com/v1/package/gh/chanhf/zvlook-curves@main/flat') throw new Error('bad parts');
const manifest = lib.manifestFromJsdelivrFlat(parts, {
  files: [
    { name: '/packs/VSCO2.bin', size: 38832 },
    { name: '/packs/VSCO1.bin', size: 38832 },
    { name: '/packs/README.txt', size: 10 },
    { name: '/other.bin', size: 10 },
    { name: '/packs/VSCO3.bin', size: 21584 },
  ],
});
if (manifest.packs.length !== 3) throw new Error('expected 3 packs, got ' + manifest.packs.length);
if (manifest.packs[0].name !== 'VSCO1' || manifest.packs[0].title !== 'VSCO 1 · 经典负片与黑白') throw new Error('bad sort/title');
if (manifest.packs[1].url !== 'https://cdn.jsdelivr.net/gh/chanhf/zvlook-curves@main/packs/VSCO2.bin') throw new Error('bad url: ' + manifest.packs[1].url);
console.log('library directory unit tests OK');