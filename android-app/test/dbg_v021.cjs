const { chromium } = require('C:/Users/ccchf/AppData/Local/Doubao/User Data/Profile 2/.doubao/agent_mode/workspace/ui_test_runner/node_modules/playwright-core');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App/app/src/main/assets/www';
const MOCK = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App/test/mock_camera_init.js';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css', '.raw': 'application/octet-stream', '.bin': 'application/octet-stream', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => { const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res); });
(async () => {
  await new Promise((r) => server.listen(8773, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.on('console', (m) => console.log('CONSOLE', m.type(), m.text()));
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.addInitScript({ path: MOCK });
  await page.goto('http://127.0.0.1:8773/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1');
  await page.click('[data-page="transfer"] [data-open="transfer-connect"]');
  await page.waitForSelector('lut-transfer-connect [data-role="qr"]', { state: 'visible' });
  await page.click('lut-transfer-connect [data-role="qr"]');
  await page.waitForTimeout(4500);
  const info = await page.evaluate(() => ({
    mockLog: window.__mockLog,
    lutLog: (window.LutLog?.getLogs?.() || []).map((x) => `${x.tag}:${x.event}:${x.detail || x.message || ''}`),
    sub: document.querySelector('.lut-page[data-page="transfer"] [data-subtitle]')?.textContent,
    linkErr: document.querySelector('lut-transfer-connect [data-role="linkError"]')?.textContent,
    linkSt: document.querySelector('lut-transfer-connect [data-role="linkStatus"]')?.textContent,
    cards: document.querySelectorAll('lut-transfer-gallery .lut-photo-card').length,
  }));
  console.log(JSON.stringify(info, null, 1));
  await browser.close(); server.close();
})();