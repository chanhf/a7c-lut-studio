// v0.3.21 回归：放大页左上角显示曲线名/原图（同外层标签）；中文包名上传相机（新版直接 UTF-8，旧版自动回退 ASCII 兼容包名）
// 运行：node test/ui_v047_zoom_label_unicode_upload_check.cjs
const { chromium } = require('C:/Users/ccchf/AppData/Local/Doubao/User Data/Profile 2/.doubao/agent_mode/workspace/ui_test_runner/node_modules/playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');

const APP = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App';
const ROOT = path.join(APP, 'app/src/main/assets/www');
const TEST_DIR = path.join(APP, 'test');
const MOCK_INIT = path.join(TEST_DIR, 'mock_camera_init.js');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.raw': 'application/octet-stream', '.bin': 'application/octet-stream', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(path.normalize(ROOT)) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(p).pipe(res);
});

(async () => {
  await new Promise((r) => server.listen(8787, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript({ path: MOCK_INIT });
  await page.goto('http://127.0.0.1:8787/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.waitForTimeout(120);

  // 准备中文名本地包
  const seeded = await page.evaluate(async () => {
    const packs = await import('/js/core/packs.js');
    const raw = new Uint8Array(await (await fetch('./assets/default-18.bin')).arrayBuffer());
    const a = await packs.importPackBytes('中文滤镜.bin', raw, { overwrite: true });
    const b = await packs.importPackBytes('我的滤镜包.bin', raw, { overwrite: true });
    const { store } = await import('/js/core/store.js');
    store.selectPack(a.pack.id);
    return { a: a.pack.id, b: b.pack.id, list: (store.packs || []).map((p) => p.id) };
  });
  check('可导入中文名本地滤镜包', !!(seeded.a && seeded.b && seeded.list.includes(seeded.a)), JSON.stringify(seeded));

  // 1) 放大页左上角显示曲线名 / 原图（同外层 stageTag）
  await page.click('.lut-tab[data-tab="lut"]');
  await page.waitForTimeout(100);
  await page.click('[data-page="lut"] [data-open="preview"]');
  await page.waitForFunction(() => {
    const p = document.querySelector('lut-preview');
    return p && p._hasDrawn && p._width > 0;
  }, { timeout: 60000 });
  await page.waitForTimeout(250);
  await page.locator('lut-preview canvas').click();
  await page.waitForFunction(() => document.querySelector('lut-preview')._zoomOpen === true, { timeout: 5000 });
  const z0 = await page.evaluate(() => {
    const p = document.querySelector('lut-preview');
    const b = p.querySelector('[data-role="zoomCompare"]');
    const tag = p.querySelector('[data-role="stageTag"]').textContent.trim();
    const r = b.getBoundingClientRect();
    return { text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed'), tag, left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width) };
  });
  check('放大页左上角默认显示当前曲线名（与外层标签一致，不是「对比」）',
    z0.text === z0.tag && z0.text && z0.text !== '对比' && z0.text !== '原图' && z0.pressed === 'false' && z0.left <= 20 && z0.top <= 60 && z0.width >= 44,
    JSON.stringify(z0));
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v047_zoom_label.png') });
  await page.tap('lut-preview [data-role="zoomCompare"]');
  await page.waitForTimeout(100);
  const z1 = await page.evaluate(async () => {
    const p = document.querySelector('lut-preview');
    const { store } = await import('/js/core/store.js');
    return { compare: !!store.compare, open: p._zoomOpen, text: p.querySelector('[data-role="zoomCompare"]').textContent.trim(), pressed: p.querySelector('[data-role="zoomCompare"]').getAttribute('aria-pressed') };
  });
  check('点击后显示「原图」且保持放大、进入对比',
    z1.compare && z1.open && z1.text === '原图' && z1.pressed === 'true', JSON.stringify(z1));
  await page.waitForTimeout(380);
  await page.tap('lut-preview [data-role="zoomCompare"]');
  await page.waitForTimeout(100);
  const z2 = await page.evaluate(async () => {
    const p = document.querySelector('lut-preview');
    const { store } = await import('/js/core/store.js');
    return { compare: !!store.compare, open: p._zoomOpen, text: p.querySelector('[data-role="zoomCompare"]').textContent.trim(), pressed: p.querySelector('[data-role="zoomCompare"]').getAttribute('aria-pressed'), tag: p.querySelector('[data-role="stageTag"]').textContent.trim() };
  });
  check('再次点击恢复曲线名且仍保持放大',
    !z2.compare && z2.open && z2.text === z2.tag && z2.text !== '原图' && z2.pressed === 'false', JSON.stringify(z2));
  await page.tap('lut-preview [data-role="zoomClose"]');
  await page.waitForFunction(() => document.querySelector('lut-preview')._zoomOpen === false, { timeout: 5000 });
  await page.waitForTimeout(420);

  // 2) 新版模块（支持 UTF-8）：中文包名直接按 UTF-8 编码上传，不发生双重编码
  await page.tap('lut-preview [data-role="sendToCamera"]');
  await page.waitForFunction(() => {
    const n = document.querySelector('lut-preview [data-role="sendNotice"]');
    return n && !n.hidden && /已传输|已覆盖/.test(n.textContent);
  }, { timeout: 15000 });
  const uni = await page.evaluate(() => {
    const n = document.querySelector('lut-preview [data-role="sendNotice"]');
    const s = window.__mockState;
    const puts = s.cameraPackPuts.slice();
    const urls = s.log.filter((x) => x.kind === 'http' && x.method === 'PUT' && x.url.includes(':7790/api/v1/packs/')).map((x) => x.url);
    return { notice: n.textContent.trim(), puts: puts.map((p) => p.name), lastUrl: urls[urls.length - 1] || '' };
  });
  check('新版相机模组：中文包名直接按 UTF-8 编码上传成功',
    uni.puts[uni.puts.length - 1] === '中文滤镜' && /已传输 中文滤镜\.bin/.test(uni.notice)
      && uni.lastUrl.includes('%E4%B8%AD%E6%96%87%E6%BB%A4%E9%95%9C') && !uni.lastUrl.includes('%25E4'),
    JSON.stringify(uni));

  // 3) 旧版模块（拒绝非 ASCII）：自动回退 ASCII 兼容包名并提示
  await page.evaluate(async () => {
    window.__mockRejectNonAsciiPacks = true;
    window.__mockState.cameraPackPuts = [];
    window.__mockState.log.length = 0;
    const { store } = await import('/js/core/store.js');
    const p = store.packs.find((x) => x.id === 'local:我的滤镜包');
    store.selectPack(p.id);
  });
  await page.waitForTimeout(150);
  await page.tap('lut-preview [data-role="sendToCamera"]');
  await page.waitForFunction(() => {
    const n = document.querySelector('lut-preview [data-role="sendNotice"]');
    return n && !n.hidden && /兼容包名/.test(n.textContent);
  }, { timeout: 15000 });
  const alt = await page.evaluate(() => {
    const n = document.querySelector('lut-preview [data-role="sendNotice"]');
    const puts = window.__mockState.cameraPackPuts.slice();
    const urls = window.__mockState.log.filter((x) => x.kind === 'http' && x.method === 'PUT' && x.url.includes(':7790/api/v1/packs/')).map((x) => x.url);
    return { notice: n.textContent.trim(), puts: puts.map((p) => p.name), urls };
  });
  const asciiRe = /^pack_[0-9a-f]{8}$/;
  check('旧版相机模组：中文包名被拒后自动改用 ASCII 兼容包名重试并成功',
    alt.puts.length === 1 && asciiRe.test(alt.puts[0])
      && /已传输 .+\.bin 到相机/.test(alt.notice) && /兼容包名/.test(alt.notice)
      && alt.urls.length === 2 && alt.urls[0].includes(encodeURIComponent('我的滤镜包')) && alt.urls[1].includes(alt.puts[0]),
    JSON.stringify(alt));

  // 4) 相机 LUT 管理页上传入口也复用同一回退逻辑
  await page.click('[data-page="lut"] [data-back]');
  await page.waitForTimeout(100);
  await page.click('[data-page="lut"] [data-open="camera"]');
  await page.waitForSelector('lut-camera');
  await page.click('lut-camera [data-role="connect"]');
  await page.waitForFunction(() => {
    const c = document.querySelector('lut-camera');
    return c && c.querySelector('[data-role="status"]').textContent.includes('已连接');
  }, { timeout: 8000 });
  const camUpload = await page.evaluate(async () => {
    const cam = document.querySelector('lut-camera');
    const packs = await import('/js/core/packs.js');
    const { store } = await import('/js/core/store.js');
    const pack = store.packs.find((x) => x.id === 'local:我的滤镜包');
    const bytes = packs.getPackBytes(pack);
    window.__mockRejectNonAsciiPacks = true;
    window.__mockState.cameraPackPuts = [];
    window.__mockState.log.length = 0;
    await cam._uploadPack(pack, bytes, false);
    const urls = window.__mockState.log.filter((x) => x.kind === 'http' && x.method === 'PUT' && x.url.includes(':7790/api/v1/packs/')).map((x) => x.url);
    return {
      notice: cam._noticeObj ? cam._noticeObj.text : '',
      kind: cam._noticeObj ? cam._noticeObj.kind : '',
      puts: window.__mockState.cameraPackPuts.map((p) => p.name),
      urls,
    };
  });
  check('相机管理页上传中文包名同样自动回退兼容包名',
    camUpload.kind === 'ok' && camUpload.puts.length === 1 && asciiRe.test(camUpload.puts[0])
      && camUpload.urls.length === 2 && camUpload.urls[0].includes(encodeURIComponent('我的滤镜包'))
      && /兼容包名/.test(camUpload.notice),
    JSON.stringify(camUpload));
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v047_unicode_upload.png') });

  check('场景无 pageerror / console.error',
    errors.filter((e) => !/Failed to load resource|mock: no route/.test(e)).length === 0, errors.join(' | '));

  await context.close();
  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); try { server.close(); } catch (_) {} process.exit(1); });
