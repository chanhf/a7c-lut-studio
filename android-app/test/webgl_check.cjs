const { chromium } = require('C:/Users/ccchf/AppData/Local/Doubao/User Data/Profile 2/.doubao/agent_mode/workspace/ui_test_runner/node_modules/playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.mjs': 'application/javascript', '.raw': 'application/octet-stream', '.bin': 'application/octet-stream', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(path.normalize(ROOT)) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': mime[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(p).pipe(res);
});
(async () => {
  await new Promise(r => server.listen(8766, '127.0.0.1', r));
  const args = process.argv.slice(2);
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', ...args] });
  const page = await browser.newPage();
  page.on('console', m => console.log('[console]', m.type(), m.text()));
  page.on('pageerror', e => console.log('[pageerror]', e.message));
  await page.goto('http://127.0.0.1:8766/test/webgl_test.html');
  await page.waitForFunction(() => window.__glTest, { timeout: 120000 });
  const out = await page.evaluate(() => window.__glTest);
  console.log(JSON.stringify(out, null, 2));
  await browser.close();
  server.close();
  process.exit(out.ok && out.compare && out.compare.maxD <= 2 ? 0 : 1);
})();