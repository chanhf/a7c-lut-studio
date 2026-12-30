// 在线滤镜库实时联网检查：当前 zvlook-curves/packs 应实时返回 8 个包，并带出作者
const base = new URL('../app/src/main/assets/www/', import.meta.url);
const lib = await import(new URL('js/core/library.js', base).href);
const url = 'https://cdn.jsdelivr.net/gh/chanhf/zvlook-curves@main/packs/';
const parts = lib.jsdelivrDirParts(url);
const r = await fetch(parts.githubApiUrl + '&t=' + Date.now(), { headers: { 'Cache-Control': 'no-cache', Accept: 'application/vnd.github+json', 'User-Agent': 'a7clut-test' } });
if (!r.ok) throw new Error('GitHub contents HTTP ' + r.status);
const entries = await r.json();
const rr = await fetch(parts.readmeUrl + '?t=' + Date.now(), { headers: { 'Cache-Control': 'no-cache', 'User-Agent': 'a7clut-test' } });
const readme = rr.ok ? await rr.text() : '';
const manifest = lib.manifestFromGitHubContents(parts, entries, readme);
console.log(manifest.packs.map((p) => `${p.name} | ${p.title} | ${p.author || '(无作者)'} | ${p.size} B`).join('\n'));
if (manifest.packs.length !== 8) throw new Error(`expected 8 packs, got ${manifest.packs.length}`);
if (manifest.packs.some((p) => !p.author)) throw new Error('missing author: ' + manifest.packs.filter((p) => !p.author).map((p) => p.name).join(','));
console.log('library live check OK: 8 packs with authors');
