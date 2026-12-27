// v0.3.7 滤镜预览强度回归：拖动 input / 仅 change / 0%-50%-100% / 自动退出原图对比 / 移动端滑动
// 运行：node test/ui_v037_preview_check.cjs
const { chromium } = require('C:/Users/ccchf/AppData/Local/Doubao/User Data/Profile 2/.doubao/agent_mode/workspace/ui_test_runner/node_modules/playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App/app/src/main/assets/www';
const TEST_DIR = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App/test';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.raw': 'application/octet-stream', '.bin': 'application/octet-stream', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(path.normalize(ROOT)) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': mime[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(p).pipe(res);
});
const hash = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);

(async () => {
  await new Promise((r) => server.listen(8778, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'zh-CN' });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });

  await page.goto('http://127.0.0.1:8778/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.click('.lut-tab[data-tab="lut"]');
  await page.click('[data-page="lut"] [data-open="preview"]');
  await page.waitForFunction(() => {
    const p = document.querySelector('lut-preview');
    return p && p._hasDrawn && p._mode === 'linear_gl';
  }, { timeout: 60000 });
  await page.waitForTimeout(350);

  const canvas = page.locator('lut-preview canvas');
  const shot = async () => hash(await canvas.screenshot());
  const setStrength = async (pct, mode = 'input') => {
    await page.evaluate(({ pct, mode }) => {
      const el = document.querySelector('lut-preview [data-role="strength"]');
      el.value = String(pct);
      if (mode === 'change') {
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (mode === 'both') {
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }, { pct, mode });
    await page.waitForTimeout(320);
  };
  const snap = () => page.evaluate(() => {
    const p = document.querySelector('lut-preview');
    return {
      strength: window.LutApp.store.strength,
      compare: window.LutApp.store.compare,
      out: p.querySelector('[data-role="strengthOut"]').textContent,
      pressed: p.querySelector('[data-role="compare"]').getAttribute('aria-pressed'),
      compareText: p.querySelector('[data-role="compare"]').textContent,
      key: p._lastKey,
      meta: p.querySelector('[data-role="meta"]').textContent,
      hasDrawn: p._hasDrawn,
    };
  });

  // 选一个风格明显的 Look（FL，第 4 槽）验证强度变化
  await page.selectOption('lut-preview [data-role="look"]', '4');
  await page.waitForTimeout(320);
  const h100 = await shot();
  const s100 = await snap();

  await setStrength(50, 'input');
  const h50 = await shot();
  const s50 = await snap();

  await setStrength(0, 'input');
  const h0 = await shot();
  const s0 = await snap();

  // 模拟部分 WebView 只派发 change（不派发 input）的情况
  await setStrength(30, 'change');
  const h30 = await shot();
  const s30 = await snap();

  // 开启原图对比后再调强度：应自动退出对比并重绘 Look
  await page.click('lut-preview [data-role="compare"]');
  await page.waitForTimeout(320);
  const hCompare = await shot();
  const sCompare = await snap();
  await setStrength(80, 'both');
  const h80 = await shot();
  const s80 = await snap();

  // 对比开启时切换 Look 也应自动退出对比
  await page.click('lut-preview [data-role="compare"]');
  await page.waitForTimeout(250);
  const sCompare2 = await snap();
  await page.selectOption('lut-preview [data-role="look"]', '5');
  await page.waitForTimeout(350);
  const sLook5 = await snap();
  const hLook5 = await shot();

  // 移动端拖动强度条（鼠标轨迹模拟手指滑动）
  const box = await page.locator('lut-preview [data-role="strength"]').boundingBox();
  if (box) {
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.85, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5, y, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(350);
  }
  const sDrag = await snap();
  const hDrag = await shot();
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v037_preview_mobile.png') });

  const checks = [
    ['2K WebGL 预览就绪且可选到 FL Look', s100.hasDrawn && /FL/.test(s100.meta) && s100.out === '100%', JSON.stringify({ meta: s100.meta, out: s100.out })],
    ['100% → 50% 画布像素变化且百分比更新', h100 !== h50 && s50.out === '50%' && Math.abs(s50.strength - 0.5) < 0.001 && /0\.500/.test(s50.key), `${h100} -> ${h50} @${s50.out}`],
    ['50% → 0% 画布像素变化且强度为 0', h0 !== h50 && h0 !== h100 && s0.out === '0%' && s0.strength === 0 && /0\.000/.test(s0.key), `${h50} -> ${h0} @${s0.out}`],
    ['仅派发 change 事件也能更新强度与画面', h30 !== h0 && s30.out === '30%' && Math.abs(s30.strength - 0.3) < 0.001 && /0\.300/.test(s30.key), JSON.stringify({ hash: h30, out: s30.out, key: s30.key })],
    ['原图对比开启时状态正确', sCompare.compare === true && sCompare.pressed === 'true' && sCompare.compareText.includes('对比中'), JSON.stringify({ compare: sCompare.compare, text: sCompare.compareText })],
    ['对比开启后调强度会自动关闭对比并重绘 Look', s80.compare === false && s80.pressed === 'false' && s80.out === '80%' && s80.compareText === '原图对比' && h80 !== hCompare && h80 !== h30, JSON.stringify({ hash: `${hCompare} -> ${h80}`, out: s80.out, compare: s80.compare })],
    ['对比开启时切换 Look 自动退出对比并显示新 Look', sCompare2.compare === true && sLook5.compare === false && sLook5.pressed === 'false' && /FL2/.test(sLook5.meta) && hLook5 !== h80, JSON.stringify({ meta: sLook5.meta, compare: sLook5.compare })],
    ['移动端拖动强度条会更新数值与画布', !!box && Math.abs(sDrag.strength - s80.strength) > 0.05 && sDrag.out !== s80.out && hDrag !== hLook5, JSON.stringify({ strength: sDrag.strength, out: sDrag.out, hash: hDrag })],
    ['无脚本/控制台错误', errs.length === 0, errs.join(' | ')],
  ];

  let failed = 0;
  for (const [name, ok, detail] of checks) {
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
  }
  console.log(JSON.stringify({ hashes: { h100, h50, h0, h30, hCompare, h80, hLook5, hDrag }, states: { s100, s50, s0, s30, s80, sLook5, sDrag }, errs }, null, 2));
  await browser.close();
  server.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });