// v0.3.13 顺序联动回归：采用相机已有顺序、管理上移/删除后同步 /api/v1/order
// 运行：node test/ui_v041_order_check.cjs
const { chromium } = require('C:/Users/ccchf/AppData/Local/Doubao/User Data/Profile 2/.doubao/agent_mode/workspace/ui_test_runner/node_modules/playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');

const APP = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App';
const ROOT = path.join(APP, 'app/src/main/assets/www');
const MOCK_INIT = path.join(APP, 'test/mock_camera_init.js');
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
  await new Promise((r) => server.listen(8776, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript({ path: MOCK_INIT });
  await page.addInitScript(() => {
    window.__mockState.cameraOrder = ['film', 'demo'];
  });
  await page.goto('http://127.0.0.1:8776/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.waitForTimeout(150);
  await page.click('.lut-tab[data-tab="lut"]');
  await page.click('[data-page="lut"] [data-open="camera"]');
  await page.waitForSelector('lut-camera');
  await page.click('lut-camera [data-role="connect"]');
  await page.waitForFunction(() => {
    const c = document.querySelector('lut-camera');
    return c && c.querySelector('[data-role="status"]').textContent.includes('已连接') && c.querySelectorAll('.lut-cam-row').length === 2;
  }, { timeout: 8000 });
  let info = await page.evaluate(() => ({
    rows: [...document.querySelectorAll('lut-camera .lut-cam-name')].map((x) => x.textContent.trim()),
    saved: JSON.parse(localStorage.getItem('a7clut.cameraPackOrder.v1') || '[]'),
    cameraOrder: window.__mockState.cameraOrder,
    puts: window.__mockState.cameraOrderPuts,
  }));
  check('本地顺序为空时采用相机已有顺序', info.rows.join(',') === 'film,demo' && info.saved.join(',') === 'film,demo', JSON.stringify(info));

  await page.click('lut-camera [data-role="manage"]');
  await page.waitForFunction(() => {
    const item = document.querySelector('lut-camera .lut-cam-item.is-managed');
    return item && item.querySelectorAll('.lut-cam-look-row').length >= 2;
  }, { timeout: 6000 });
  await page.click('lut-camera .lut-cam-item.is-managed [data-action="moveDown"]');
  await page.waitForFunction(() => JSON.stringify(window.__mockState.cameraOrder) === JSON.stringify(['demo', 'film']), { timeout: 3000 });
  info = await page.evaluate(() => ({
    rows: [...document.querySelectorAll('lut-camera .lut-cam-name')].map((x) => x.textContent.trim()),
    cameraOrder: window.__mockState.cameraOrder,
    saved: JSON.parse(localStorage.getItem('a7clut.cameraPackOrder.v1') || '[]'),
  }));
  check('上移后写回相机顺序文件', info.rows.join(',') === 'demo,film' && info.cameraOrder.join(',') === 'demo,film' && info.saved.join(',') === 'demo,film', JSON.stringify(info));

  await page.click('lut-camera [data-role="manage"]');
  await page.waitForTimeout(80);
  await page.click('lut-camera .lut-cam-item:nth-child(1) [data-action="delete"]');
  await page.waitForSelector('lut-camera [data-role="confirm"]:not([hidden])');
  await page.click('lut-camera [data-role="confirmYes"]');
  await page.waitForFunction(() => document.querySelectorAll('lut-camera .lut-cam-row').length === 1
    && JSON.stringify(window.__mockState.cameraOrder) === JSON.stringify(['film']), { timeout: 5000 });
  info = await page.evaluate(() => ({
    rows: [...document.querySelectorAll('lut-camera .lut-cam-name')].map((x) => x.textContent.trim()),
    cameraOrder: window.__mockState.cameraOrder,
    saved: JSON.parse(localStorage.getItem('a7clut.cameraPackOrder.v1') || '[]'),
  }));
  check('删除后同步剩余顺序', info.rows.join(',') === 'film' && info.cameraOrder.join(',') === 'film' && info.saved.join(',') === 'film', JSON.stringify(info));

  check('顺序联动场景无 pageerror / console.error', errors.filter((e) => !/Failed to load resource|mock: no route/.test(e)).length === 0, errors.join(' | '));
  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); try { server.close(); } catch (_) {} process.exit(1); });
