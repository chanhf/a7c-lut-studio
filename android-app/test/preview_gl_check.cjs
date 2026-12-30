// 2K WebGL 预览回归：打开滤镜预览，验证 Look 渲染、原图对比、强度变化都会改变画布像素
// 运行：node test/preview_gl_check.cjs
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
  await new Promise((r) => server.listen(8767, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, locale: 'zh-CN' });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  const t0 = Date.now();
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.click('.lut-tab[data-tab="lut"]');
  await page.click('[data-page="lut"] [data-open="preview"]');
  await page.waitForFunction(() => {
    const p = document.querySelector('lut-preview');
    return p && p._hasDrawn && p._mode === 'linear_gl'
      && p.querySelector('[data-role="source"]')?.textContent.includes('2560×1440');
  }, { timeout: 60000 });
  await page.waitForTimeout(500);
  const canvas = page.locator('lut-preview canvas');
  const shot = async () => hash(await canvas.screenshot());
  const info = await page.evaluate(() => {
    const p = document.querySelector('lut-preview');
    return { mode: p._mode, width: p._width, height: p._height, source: p.querySelector('[data-role="source"]').textContent, meta: p.querySelector('[data-role="meta"]').textContent };
  });
  const hLook = await shot();
  await page.click('lut-preview [data-role="compare"]');
  await page.waitForTimeout(500);
  const hCompare = await shot();
  const compareOn = await page.evaluate(() => ({ pressed: document.querySelector('lut-preview [data-role="compare"]').getAttribute('aria-pressed'), key: document.querySelector('lut-preview')._lastKey }));
  await page.click('lut-preview [data-role="compare"]');
  await page.waitForTimeout(500);
  const hRestored = await shot();
  await page.evaluate(() => {
    const el = document.querySelector('lut-preview [data-role="strength"]');
    el.value = '40';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(500);
  const hStrength = await shot();
  const strengthInfo = await page.evaluate(() => ({ value: document.querySelector('lut-preview [data-role="strength"]').value, out: document.querySelector('lut-preview [data-role="strengthOut"]').textContent }));
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_preview_2k.png'), fullPage: true });

  // 点击预览图放大：适应屏幕 → 点击图片 2× 可滚动 → 关闭；再测 Esc 退出
  await page.click('lut-preview canvas');
  await page.waitForTimeout(250);
  const zoomOpen = await page.evaluate(() => {
    const p = document.querySelector('lut-preview');
    const st = p.querySelector('[data-role="stage"]');
    const cv = p.querySelector('[data-role="canvas"]');
    const close = p.querySelector('[data-role="zoomClose"]');
    const r = st.getBoundingClientRect();
    return {
      open: st.classList.contains('is-zoom-open'),
      magnified: st.classList.contains('is-magnified'),
      lock: document.body.classList.contains('lut-zoom-lock'),
      closeVisible: getComputedStyle(close).display !== 'none',
      stage: `${Math.round(r.width)}x${Math.round(r.height)}`,
      canvasVisible: cv.getBoundingClientRect().width > 100,
      hintHidden: p.querySelector('[data-role="zoomHint"]').hidden,
    };
  });
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_preview_zoom.png') });
  await page.click('lut-preview canvas');
  await page.waitForTimeout(200);
  const zoom2x = await page.evaluate(() => {
    const p = document.querySelector('lut-preview');
    const st = p.querySelector('[data-role="stage"]');
    const cv = p.querySelector('[data-role="canvas"]');
    return {
      magnified: st.classList.contains('is-magnified'),
      scrollable: st.scrollWidth > st.clientWidth + 20,
      canvasWidth: Math.round(cv.getBoundingClientRect().width),
      viewport: window.innerWidth,
      tip: p.querySelector('[data-role="zoomTip"]').textContent,
      compareBtn: (() => {
        const b = p.querySelector('[data-role="zoomCompare"]');
        const r = b.getBoundingClientRect();
        return { text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed'), left: Math.round(r.left), top: Math.round(r.top) };
      })(),
      scrollLeft: st.scrollLeft,
      maxScrollLeft: st.scrollWidth - st.clientWidth,
      scrollTop: st.scrollTop,
      maxScrollTop: st.scrollHeight - st.clientHeight,
    };
  });
  const zoomCompare = await page.evaluate(() => {
    const b = document.querySelector('lut-preview [data-role="zoomCompare"]');
    const st = document.querySelector('lut-preview [data-role="stage"]');
    return {
      text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed'), open: st.classList.contains('is-zoom-open'),
      tag: document.querySelector('lut-preview [data-role="stageTag"]').textContent.trim(),
    };
  });
  await page.click('lut-preview [data-role="zoomCompare"]');
  await page.waitForTimeout(120);
  const zoomCompareOn = await page.evaluate(async () => {
    const p = document.querySelector('lut-preview');
    const { store } = await import('/js/core/store.js');
    return {
      compare: !!store.compare,
      text: p.querySelector('[data-role="zoomCompare"]').textContent.trim(),
      pressed: p.querySelector('[data-role="zoomCompare"]').getAttribute('aria-pressed'),
      open: p._zoomOpen,
      stageTag: p.querySelector('[data-role="stageTag"]').textContent.trim(),
    };
  });
  await page.waitForTimeout(380);
  await page.click('lut-preview [data-role="zoomCompare"]');
  await page.waitForTimeout(120);
  const zoomCompareOff = await page.evaluate(() => {
    const p = document.querySelector('lut-preview');
    return {
      text: p.querySelector('[data-role="zoomCompare"]').textContent.trim(),
      pressed: p.querySelector('[data-role="zoomCompare"]').getAttribute('aria-pressed'),
      open: p._zoomOpen,
      stageTag: p.querySelector('[data-role="stageTag"]').textContent.trim(),
    };
  });
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_preview_zoom_2x.png') });
  await page.click('lut-preview [data-role="zoomClose"]');
  await page.waitForTimeout(150);
  const zoomClosed = await page.evaluate(() => {
    const st = document.querySelector('lut-preview [data-role="stage"]');
    return { open: st.classList.contains('is-zoom-open'), lock: document.body.classList.contains('lut-zoom-lock') };
  });
  await page.click('lut-preview canvas');
  await page.waitForTimeout(120);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);
  const zoomEsc = await page.evaluate(() => document.querySelector('lut-preview [data-role="stage"]').classList.contains('is-zoom-open'));

  const checks = [
    ['2K WebGL 预览加载完成', info.mode === 'linear_gl' && info.width === 2560 && info.height === 1440 && info.source.includes('2560×1440'), JSON.stringify(info)],
    ['点击原图对比后画布像素变化', hLook !== hCompare && compareOn.pressed === 'true', `${hLook} -> ${hCompare}`],
    ['关闭原图对比后恢复 Look 画面', hRestored !== hCompare, `${hCompare} -> ${hRestored}`],
    ['调整强度后画布像素变化', hStrength !== hLook && strengthInfo.value === '40', `${hLook} -> ${hStrength} @${strengthInfo.out}`],
    ['点击预览图打开全屏放大层', zoomOpen.open && !zoomOpen.magnified && zoomOpen.lock && zoomOpen.closeVisible && zoomOpen.canvasVisible && zoomOpen.hintHidden === false && zoomOpen.stage === '1280x1000', JSON.stringify(zoomOpen)],
    ['放大层内点击图片切换 2× 并支持横向滚动', zoom2x.magnified && zoom2x.scrollable && zoom2x.canvasWidth > zoom2x.viewport * 1.8 && /恢复适应屏幕/.test(zoom2x.tip), JSON.stringify(zoom2x)],
    ['2× 放大后默认居中（横纵滚动位于中点）', Math.abs(zoom2x.scrollLeft - zoom2x.maxScrollLeft / 2) <= 2 && Math.abs(zoom2x.scrollTop - zoom2x.maxScrollTop / 2) <= 2, `left=${zoom2x.scrollLeft}/${zoom2x.maxScrollLeft} top=${zoom2x.scrollTop}/${zoom2x.maxScrollTop}`],
    ['放大层左上角显示曲线名/原图（同外层标签），点击可切换对比且不关闭放大层', zoom2x.compareBtn.text === zoomCompare.tag && zoom2x.compareBtn.text !== '对比' && zoom2x.compareBtn.pressed === 'false' && zoom2x.compareBtn.left <= 20 && zoom2x.compareBtn.top <= 40 && zoomCompare.text === zoomCompare.tag && zoomCompare.pressed === 'false' && zoomCompare.open && zoomCompareOn.compare && zoomCompareOn.text === '原图' && zoomCompareOn.pressed === 'true' && zoomCompareOn.open && zoomCompareOn.stageTag === '原图' && zoomCompareOff.text === zoomCompareOff.stageTag && zoomCompareOff.text !== '原图' && zoomCompareOff.pressed === 'false' && zoomCompareOff.open, JSON.stringify({ btn: zoom2x.compareBtn, zoomCompare, zoomCompareOn, zoomCompareOff })],
    ['关闭按钮可退出放大并解除滚动锁', !zoomClosed.open && !zoomClosed.lock, JSON.stringify(zoomClosed)],
    ['Esc 可退出预览放大', !zoomEsc, `open=${zoomEsc}`],
    ['无脚本/控制台错误', errs.length === 0, errs.join(' | ')],
  ];
  let failed = 0;
  for (const [name, ok, detail] of checks) {
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
  }
  console.log(JSON.stringify({ loadMs: Date.now() - t0, info, compareOn, hashes: { hLook, hCompare, hRestored, hStrength }, errs }, null, 2));
  await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });