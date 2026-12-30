// 在线滤镜库目录解析单测：实时 GitHub Contents API 目录 + README 作者解析 + jsDelivr 兜底
const base = new URL('../app/src/main/assets/www/', import.meta.url);
const lib = await import(new URL('js/core/library.js', base).href);
const url = 'https://cdn.jsdelivr.net/gh/chanhf/zvlook-curves@main/packs/';
const urls = lib.resolveLibraryUrls(url);
if (!urls.includes('https://cdn.jsdelivr.net/gh/chanhf/zvlook-curves@main/packs/index.json')) throw new Error('missing index candidate: ' + urls);
const parts = lib.jsdelivrDirParts(url);
if (!parts || parts.apiUrl !== 'https://data.jsdelivr.com/v1/package/gh/chanhf/zvlook-curves@main/flat') throw new Error('bad parts');
if (parts.githubApiUrl !== 'https://api.github.com/repos/chanhf/zvlook-curves/contents/packs?ref=main') throw new Error('bad github api url: ' + parts.githubApiUrl);
if (parts.rawBaseUrl !== 'https://raw.githubusercontent.com/chanhf/zvlook-curves/main/packs/') throw new Error('bad raw base: ' + parts.rawBaseUrl);

const readme = `
| # | 包 | 说明 | 作者 |
| --- | --- | --- | --- |
| 1 | **VSCO1** | VSCO 1 · 经典负片与黑白 | Evan |
| 2 | **VSCO2** | VSCO 2 · 人像负片 / 宝丽来 / 反转片 | Evan |
| 6 | **日夜胶卷** | 日夜胶卷 · 13 款电影与胶卷模拟 | 小红书：郑星星儿 |
| 7 | **GLOAM** | GLOAM · 16 款胶片与理光风格 | 小红书：郑星星儿 |
| 8 | **星星净色集-6款** | 星星净色集 · 6 款清透色调 | 小红书：郑星星儿 |
### VSCO2 · VSCO 2（18 条 · 38,832 B · 作者：Evan）
`;
const meta = lib.parseReadmePackMeta(readme);
if (meta.vsco1.author !== 'Evan') throw new Error('bad readme author: ' + JSON.stringify(meta.vsco1));
if (meta['日夜胶卷'].author !== '小红书：郑星星儿') throw new Error('bad chinese author');
const entries = [
  { name: 'VSCO2.bin', size: 38832, type: 'file', download_url: 'https://raw.githubusercontent.com/chanhf/zvlook-curves/main/packs/VSCO2.bin' },
  { name: 'VSCO1.bin', size: 38832, type: 'file', download_url: 'https://raw.githubusercontent.com/chanhf/zvlook-curves/main/packs/VSCO1.bin' },
  { name: 'GLOAM.bin', size: 32000, type: 'file', download_url: 'https://raw.githubusercontent.com/chanhf/zvlook-curves/main/packs/GLOAM.bin' },
  { name: '日夜胶卷.bin', size: 28052, type: 'file', download_url: 'https://raw.githubusercontent.com/chanhf/zvlook-curves/main/packs/%E6%97%A5%E5%A4%9C%E8%83%B6%E5%8D%B7.bin' },
  { name: 'README.md', size: 100, type: 'file' },
];
const manifest = lib.manifestFromGitHubContents(parts, entries, readme);
if (manifest.packs.length !== 4) throw new Error('expected 4 packs, got ' + manifest.packs.length);
if (manifest.packs[0].name !== 'VSCO1' || manifest.packs[0].title !== 'VSCO 1 · 经典负片与黑白') throw new Error('bad sort/title');
if (manifest.packs[0].url !== 'https://cdn.jsdelivr.net/gh/chanhf/zvlook-curves@main/packs/VSCO1.bin') throw new Error('bad url: ' + manifest.packs[0].url);
if (!manifest.packs[0].urls.includes('https://raw.githubusercontent.com/chanhf/zvlook-curves/main/packs/VSCO1.bin')) throw new Error('missing raw fallback');
if (manifest.packs[2].author !== '小红书：郑星星儿' || manifest.packs[2].name !== '日夜胶卷') throw new Error('bad chinese pack: ' + JSON.stringify(manifest.packs[2]));
if (manifest.packs[3].author !== '小红书：郑星星儿' || manifest.packs[3].name !== 'GLOAM') throw new Error('bad GLOAM pack: ' + JSON.stringify(manifest.packs[3]));

const flat = lib.manifestFromJsdelivrFlat(parts, {
  files: [
    { name: '/packs/VSCO2.bin', size: 38832 },
    { name: '/packs/VSCO1.bin', size: 38832 },
    { name: '/packs/README.txt', size: 10 },
    { name: '/other.bin', size: 10 },
    { name: '/packs/VSCO3.bin', size: 21584 },
  ],
});
if (flat.packs.length !== 3) throw new Error('expected 3 flat packs, got ' + flat.packs.length);
if (flat.packs[0].name !== 'VSCO1' || flat.packs[0].title !== 'VSCO 1 · 经典负片与黑白') throw new Error('bad flat sort/title');
if (flat.packs[1].url !== 'https://cdn.jsdelivr.net/gh/chanhf/zvlook-curves@main/packs/VSCO2.bin') throw new Error('bad flat url: ' + flat.packs[1].url);
if (flat.packs[0].author !== 'Evan') throw new Error('flat fallback missing author');
console.log('library directory unit tests OK');
