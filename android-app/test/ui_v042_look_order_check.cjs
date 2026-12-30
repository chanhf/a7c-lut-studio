// v0.3.14 回归：本地/相机包内 Look 顺序调整（无自动无线同步；相机包需详情内显式覆盖上传）
// 运行：node test/ui_v042_look_order_check.cjs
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
  await new Promise((r) => server.listen(8778, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript({ path: MOCK_INIT });
  await page.goto('http://127.0.0.1:8778/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.waitForTimeout(120);

  // 1) 纯字节层单元：交换后包仍合法、名称交换、整包 CRC 更新
  const unit = await page.evaluate(async () => {
    const zv = await import('/js/core/zvlook.js');
    const raw = new Uint8Array(await (await fetch('./assets/default-18.bin')).arrayBuffer());
    const before = zv.parseZvlook(raw);
    const swapped = zv.swapZvlookEntries(raw, 0, 1);
    const after = zv.parseZvlook(swapped);
    return {
      before: before.entries.slice(0, 3).map((e) => e.name),
      after: after.entries.slice(0, 3).map((e) => e.name),
      crcChanged: raw[raw.length - 1] !== swapped[swapped.length - 1] || raw[raw.length - 2] !== swapped[swapped.length - 2],
      countSame: before.count === after.count,
      slotOk: after.entries[0].slot === 1 && after.entries[1].slot === 2,
    };
  });
  check('ZVLOOK 包内相邻 Look 交换后仍通过完整校验',
    unit.after[0] === unit.before[1] && unit.after[1] === unit.before[0] && unit.countSame && unit.slotOk,
    JSON.stringify(unit));

  // 2) 内置包顺序通过独立覆盖持久化，重开仍生效
  await page.click('.lut-tab[data-tab="lut"]');
  await page.click('[data-page="lut"] [data-open="local"]');
  await page.waitForSelector('lut-local-packs');
  await page.click('lut-local-packs [data-role="manage"]');
  const builtinBefore = await page.evaluate(() => [...document.querySelectorAll('lut-local-packs .lut-look-manage-row .lut-look-text b')]
    .slice(0, 2).map((x) => x.textContent.trim()));
  await page.click('lut-local-packs .lut-look-manage-row:first-child [data-action="lookDown"]');
  await page.waitForTimeout(160);
  let builtinAfter = await page.evaluate(() => ({
    looks: [...document.querySelectorAll('lut-local-packs .lut-look-manage-row .lut-look-text b')].slice(0, 2).map((x) => x.textContent.trim()),
    saved: !!localStorage.getItem('a7clut.builtinPack.v1'),
  }));
  check('内置包内 Look 下移后立即更新并单独持久化',
    builtinAfter.looks[0] === builtinBefore[1] && builtinAfter.looks[1] === builtinBefore[0] && builtinAfter.saved,
    JSON.stringify({ builtinBefore, builtinAfter }));
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.click('.lut-tab[data-tab="lut"]');
  await page.click('[data-page="lut"] [data-open="local"]');
  await page.waitForSelector('lut-local-packs');
  await page.click('lut-local-packs [data-role="manage"]');
  builtinAfter = await page.evaluate(() => [...document.querySelectorAll('lut-local-packs .lut-look-manage-row .lut-look-text b')]
    .slice(0, 2).map((x) => x.textContent.trim()));
  check('重开页面后内置包 Look 顺序仍保留', builtinAfter[0] === builtinBefore[1] && builtinAfter[1] === builtinBefore[0], JSON.stringify(builtinAfter));

  // 3) 相机包内 Look 顺序：详情内显式读取原始 .bin → 交换 → 覆盖上传
  await page.evaluate(async () => {
    const raw = new Uint8Array(await (await fetch('./assets/default-18.bin')).arrayBuffer());
    let bin = '';
    for (let i = 0; i < raw.length; i += 1) bin += String.fromCharCode(raw[i]);
    window.__mockState.cameraPackBytes.demo = btoa(bin);
  });
  await page.click('[data-page="lut"] [data-back]');
  await page.waitForTimeout(80);
  await page.click('[data-page="lut"] [data-open="camera"]');
  await page.waitForSelector('lut-camera');
  await page.click('lut-camera [data-role="connect"]');
  await page.waitForFunction(() => {
    const c = document.querySelector('lut-camera');
    return c && c.querySelector('[data-role="status"]').textContent.includes('已连接') && c.querySelectorAll('.lut-cam-row').length === 2;
  }, { timeout: 8000 });
  await page.click('lut-camera .lut-cam-row [data-action="detail"]');
  await page.waitForFunction(() => document.querySelectorAll('lut-camera .lut-cam-item.open .lut-cam-look-row').length >= 2, { timeout: 5000 });
  const camBefore = await page.evaluate(() => {
    const item = document.querySelector('lut-camera .lut-cam-item.open');
    const detail = item ? item.querySelector('.lut-cam-inline') : null;
    return {
      names: [...document.querySelectorAll('lut-camera .lut-cam-inline .lut-cam-look-name')].slice(0, 3).map((x) => x.textContent.trim()),
      rowCount: document.querySelectorAll('lut-camera .lut-cam-inline .lut-cam-look-row').length,
      ups: document.querySelectorAll('lut-camera [data-action="lookUp"]').length,
      downs: document.querySelectorAll('lut-camera [data-action="lookDown"]').length,
      inlineAfterRow: !!(item && detail && item.querySelector('.lut-cam-row').nextElementSibling === detail),
      oldTable: !!document.querySelector('lut-camera .lut-table, lut-camera [data-role="detail"]'),
      detailText: detail ? detail.textContent : '',
      rowChildren: detail ? [...detail.querySelectorAll('.lut-cam-look-row:first-child > *')].map((x) => x.className) : [],
    };
  });
  check('相机包详情显示每条 Look 的上下移按钮', camBefore.ups === camBefore.rowCount && camBefore.downs === camBefore.rowCount && camBefore.names.length >= 2, JSON.stringify(camBefore));
  check('相机包详情在原包行下方直接展开，仅保留滤镜名与 ↑/↓ 排序箭头',
    camBefore.inlineAfterRow && !camBefore.oldTable
      && camBefore.rowChildren.length === 2
      && camBefore.rowChildren[0].includes('lut-cam-look-name')
      && camBefore.rowChildren[1] === 'lut-cam-ops'
      && !/饱和|淡化|反差|高光|阴影|网格|短码/.test(camBefore.detailText),
    JSON.stringify({ inlineAfterRow: camBefore.inlineAfterRow, oldTable: camBefore.oldTable, rowChildren: camBefore.rowChildren, detailText: camBefore.detailText }));
  await page.click('lut-camera .lut-cam-item.open .lut-cam-look-row:first-child [data-action="lookDown"]');
  await page.waitForFunction(() => window.__mockState.cameraPackPuts.length === 1, { timeout: 8000 });
  await page.waitForTimeout(160);
  const camAfter = await page.evaluate(async () => {
    const zv = await import('/js/core/zvlook.js');
    const put = window.__mockState.cameraPackPuts[0] || {};
    const raw = Uint8Array.from(atob(put.bodyB64 || ''), (c) => c.charCodeAt(0));
    const parsed = zv.parseZvlook(raw);
    return {
      names: [...document.querySelectorAll('lut-camera .lut-cam-inline .lut-cam-look-name')].slice(0, 3).map((x) => x.textContent.trim()),
      putName: put.name,
      overwrite: put.overwrite,
      uploadedNames: parsed.entries.slice(0, 3).map((e) => e.name),
      notice: document.querySelector('lut-camera .lut-notice')?.textContent || '',
    };
  });
  check('相机包详情下移会拉取原始包、覆盖上传并刷新顺序',
    camAfter.putName === 'demo' && camAfter.overwrite === true
      && camAfter.uploadedNames[0] === camBefore.names[1] && camAfter.uploadedNames[1] === camBefore.names[0]
      && camAfter.names[0] === camBefore.names[1] && camAfter.names[1] === camBefore.names[0],
    JSON.stringify({ camBefore: camBefore.names, camAfter }));

  check('包内排序场景无 pageerror / console.error',
    errors.filter((e) => !/Failed to load resource|mock: no route/.test(e)).length === 0, errors.join(' | '));
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v042_look_order.png'), fullPage: true });
  await context.close();
  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); try { server.close(); } catch (_) {} process.exit(1); });
