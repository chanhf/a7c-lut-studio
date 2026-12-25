const { chromium } = require('C:/Users/ccchf/AppData/Local/Doubao/User Data/Profile 2/.doubao/agent_mode/workspace/ui_test_runner/node_modules/playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App/app/src/main/assets/www';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.raw': 'application/octet-stream', '.bin': 'application/octet-stream', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(path.normalize(ROOT)) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': mime[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(p).pipe(res);
});
(async () => {
  await new Promise(r => server.listen(8767, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  const t0 = Date.now();
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => {
    const el = document.querySelector('lut-preview [data-role="source"]');
    return el && el.textContent.includes('3840×2160');
  }, { timeout: 60000 });
  await page.waitForFunction(() => {
    const p = document.querySelector('lut-preview');
    return p && p._hasDrawn && p._mode === 'linear_gl';
  }, { timeout: 30000 });
  const info = await page.evaluate(() => {
    const p = document.querySelector('lut-preview');
    const c = p.querySelector('canvas');
    function sample(x, y) {
      const gl = p._gl.gl;
      const px = new Uint8Array(4);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return Array.from(px);
    }
    return {
      mode: p._mode, width: p._width, height: p._height,
      source: p.querySelector('[data-role="source"]').textContent,
      meta: p.querySelector('[data-role="meta"]').textContent,
      canvasCss: (() => { const r = c.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })(),
      before: sample(1920, 1080),
    };
  });
  await page.evaluate(() => { const p = document.querySelector('lut-preview'); p.querySelector('[data-role="compare"]').click(); });
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => {
    const p = document.querySelector('lut-preview');
    const gl = p._gl.gl; const px = new Uint8Array(4); gl.readPixels(1920, 1080, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return { compare: window.LutApp.store.compare, rgba: Array.from(px), meta: p.querySelector('[data-role="meta"]').textContent };
  });
  await page.evaluate(() => { document.querySelector('lut-preview [data-role="compare"]').click(); });
  await page.waitForTimeout(400);
  const strength = await page.evaluate(async () => {
    const p = document.querySelector('lut-preview');
    const el = p.querySelector('[data-role="strength"]');
    el.value = '40';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 500));
    const gl = p._gl.gl; const px = new Uint8Array(4); gl.readPixels(1920, 1080, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return { value: el.value, out: p.querySelector('[data-role="strengthOut"]').textContent, rgba: Array.from(px), meta: p.querySelector('[data-role="meta"]').textContent };
  });
  await page.screenshot({ path: 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App/test/ui_preview_4k.png', fullPage: true });
  console.log(JSON.stringify({ loadMs: Date.now() - t0, info, after, strength, errs }, null, 2));
  await browser.close(); server.close();
  process.exit(errs.length ? 1 : 0);
})();