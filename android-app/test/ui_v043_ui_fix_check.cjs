// v0.3.15 回归：移动端本地包管理显示 Look 名字、上下移用箭头、放大预览点击包名关闭
// 运行：node test/ui_v043_ui_fix_check.cjs
const { chromium } = require('C:/Users/ccchf/AppData/Local/Doubao/User Data/Profile 2/.doubao/agent_mode/workspace/ui_test_runner/node_modules/playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App/app/src/main/assets/www';
const TEST_DIR = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App/test';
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
  await new Promise((r) => server.listen(8779, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'zh-CN' });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  await page.goto('http://127.0.0.1:8779/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });

  // 1) 移动端本地包管理：Look 名字与箭头按钮
  await page.click('.lut-tab[data-tab="lut"]');
  await page.click('[data-page="lut"] [data-open="local"]');
  await page.waitForSelector('lut-local-packs');
  const localState = () => page.evaluate(() => ({
    grid: document.querySelectorAll('lut-local-packs .lut-look-grid').length,
    closeBtn: document.querySelectorAll('lut-local-packs [data-action="collapse"]').length,
    closeText: document.querySelector('lut-local-packs [data-action="collapse"]')?.textContent.trim() || '',
    expanded: document.querySelector('lut-local-packs .lut-pack-main')?.getAttribute('aria-expanded'),
  }));
  let ls = await localState();
  check('本地包点开后显示 Look 列表与「关闭」按钮', ls.grid === 1 && ls.closeBtn === 1 && ls.closeText.includes('关闭'), JSON.stringify(ls));
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v043_local_close.png'), fullPage: false });
  await page.tap('lut-local-packs [data-action="collapse"]');
  await page.waitForTimeout(80);
  ls = await localState();
  check('点预览旁「关闭」按钮可收起 Look 列表', ls.grid === 0 && ls.closeBtn === 0 && ls.expanded === 'false', JSON.stringify(ls));
  await page.tap('lut-local-packs .lut-pack-main');
  await page.waitForTimeout(80);
  ls = await localState();
  check('收起后可再次点包名栏展开', ls.grid === 1 && ls.expanded === 'true', JSON.stringify(ls));
  await page.tap('lut-local-packs .lut-pack-main');
  await page.waitForTimeout(80);
  ls = await localState();
  check('点已选中的包名栏可收起（再点展开）', ls.grid === 0 && ls.expanded === 'false', JSON.stringify(ls));
  await page.tap('lut-local-packs .lut-pack-main');
  await page.waitForTimeout(80);
  await page.click('lut-local-packs [data-role="manage"]');
  await page.waitForSelector('lut-local-packs .lut-look-manage-row');
  const local = await page.evaluate(() => {
    const row = document.querySelector('lut-local-packs .lut-look-manage-row');
    const chip = row.querySelector('.lut-look-chip');
    const name = row.querySelector('.lut-look-text b');
    const btns = [...row.querySelectorAll('[data-action="lookUp"], [data-action="lookDown"]')];
    const cs = getComputedStyle(name);
    const nr = name.getBoundingClientRect();
    return {
      name: name.textContent.trim(),
      chipW: Math.round(chip.getBoundingClientRect().width),
      nameW: Math.round(nr.width),
      display: cs.display,
      visibility: cs.visibility,
      opacity: cs.opacity,
      arrows: btns.map((b) => b.textContent.trim()),
      aria: btns.map((b) => b.getAttribute('aria-label')),
    };
  });
  check('移动端本地包管理可看到 Look 名字且不被按钮挤掉',
    local.name.length > 0 && local.chipW >= 180 && local.nameW >= 40 && local.display !== 'none' && local.visibility !== 'hidden' && local.opacity !== '0',
    JSON.stringify(local));
  check('本地包内上下移按钮显示为箭头', local.arrows.join('') === '↑↓' && local.aria.join(',') === '上移,下移', JSON.stringify({ arrows: local.arrows, aria: local.aria }));

  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v043_mobile_local_manage.png'), fullPage: false });

  // 2) 放大预览：左上角改为「对比」按钮，点击切换原图且不关闭预览
  await page.click('[data-page="lut"] [data-back]');
  await page.click('[data-page="lut"] [data-open="preview"]');
  await page.waitForFunction(() => {
    const p = document.querySelector('lut-preview');
    return p && p._hasDrawn && p._width > 0;
  }, { timeout: 60000 });
  await page.waitForTimeout(300);
  await page.locator('lut-preview canvas').click();
  await page.waitForFunction(() => document.querySelector('lut-preview')._zoomOpen === true, { timeout: 5000 });
  const zoom = await page.evaluate(() => {
    const p = document.querySelector('lut-preview');
    const f = p.querySelector('[data-role="zoomCompare"]');
    const r = f.getBoundingClientRect();
    return {
      tag: f.tagName,
      text: f.textContent.trim(),
      pressed: f.getAttribute('aria-pressed'),
      title: f.getAttribute('title'),
      pointerEvents: getComputedStyle(f).pointerEvents,
      left: Math.round(r.left),
      top: Math.round(r.top),
      stageTag: p.querySelector('[data-role="stageTag"]').textContent.trim(),
      hasOldFilter: !!p.querySelector('[data-role="zoomFilter"]'),
    };
  });
  check('放大预览左上角显示曲线名（同外层标签）且无旧滤镜关闭标签',
    zoom.tag === 'BUTTON' && zoom.text === zoom.stageTag && zoom.text !== '对比' && zoom.pressed === 'false' && zoom.title === '对比原图'
      && zoom.pointerEvents === 'auto' && zoom.left <= 20 && zoom.top <= 40 && !zoom.hasOldFilter,
    JSON.stringify(zoom));
  await page.tap('lut-preview [data-role="zoomCompare"]');
  await page.waitForTimeout(120);
  const zoomOn = await page.evaluate(async () => {
    const p = document.querySelector('lut-preview');
    const { store } = await import('/js/core/store.js');
    return {
      compare: !!store.compare,
      open: p._zoomOpen,
      text: p.querySelector('[data-role="zoomCompare"]').textContent.trim(),
      pressed: p.querySelector('[data-role="zoomCompare"]').getAttribute('aria-pressed'),
      tag: p.querySelector('[data-role="stageTag"]').textContent.trim(),
    };
  });
  check('点击左上角「曲线名/原图」切换对比，不关闭放大预览',
    zoomOn.compare && zoomOn.open && zoomOn.text === '原图' && zoomOn.pressed === 'true' && zoomOn.tag === '原图',
    JSON.stringify(zoomOn));
  await page.waitForTimeout(380);
  await page.tap('lut-preview [data-role="zoomCompare"]');
  await page.waitForTimeout(120);
  const zoomOff = await page.evaluate(async () => {
    const p = document.querySelector('lut-preview');
    const { store } = await import('/js/core/store.js');
    return {
      compare: !!store.compare,
      open: p._zoomOpen,
      text: p.querySelector('[data-role="zoomCompare"]').textContent.trim(),
      pressed: p.querySelector('[data-role="zoomCompare"]').getAttribute('aria-pressed'),
      stageTag: p.querySelector('[data-role="stageTag"]').textContent.trim(),
    };
  });
  check('再次点击关闭原图对比并恢复曲线名，仍保留放大预览',
    !zoomOff.compare && zoomOff.open && zoomOff.text === zoomOff.stageTag && zoomOff.text !== '原图' && zoomOff.pressed === 'false',
    JSON.stringify(zoomOff));
  await page.tap('lut-preview [data-role="zoomClose"]');
  await page.waitForFunction(() => document.querySelector('lut-preview')._zoomOpen === false, { timeout: 5000 });

  // 3) 2× 放大后用底部「关闭预览」按钮
  await page.waitForTimeout(420);
  await page.locator('lut-preview canvas').click();
  await page.waitForFunction(() => document.querySelector('lut-preview')._zoomOpen === true, { timeout: 5000 });
  const closeBtn = await page.evaluate(() => {
    const b = document.querySelector('lut-preview [data-role="zoomCloseBtn"]');
    const r = b.getBoundingClientRect();
    return { text: b.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height), pe: getComputedStyle(b).pointerEvents };
  });
  check('放大预览底部显示「关闭预览」按钮', closeBtn.text === '关闭预览' && closeBtn.w > 80 && closeBtn.h > 30 && closeBtn.pe === 'auto', JSON.stringify(closeBtn));
  await page.locator('lut-preview canvas').click();
  await page.waitForFunction(() => document.querySelector('lut-preview')._zoomMagnified === true, { timeout: 5000 });
  await page.tap('lut-preview [data-role="zoomCloseBtn"]');
  await page.waitForFunction(() => document.querySelector('lut-preview')._zoomOpen === false, { timeout: 5000 });
  check('2× 放大状态下点击「关闭预览」按钮能关闭预览', true, '');
  await page.waitForTimeout(420);
  await page.locator('lut-preview canvas').click();
  await page.waitForFunction(() => document.querySelector('lut-preview')._zoomOpen === true, { timeout: 5000 });
  await page.tap('lut-preview [data-role="zoomClose"]');
  await page.waitForFunction(() => document.querySelector('lut-preview')._zoomOpen === false, { timeout: 5000 });
  check('右上角关闭按钮同样可关闭预览', true, '');

  check('页面无 pageerror / console.error', errors.filter((e) => !/Failed to load resource/.test(e)).length === 0, errors.join(' | '));
  await contextClose(page, browser);
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); try { server.close(); } catch (_) {} process.exit(1); });

async function contextClose(page, browser) {
  await page.context().close();
  await browser.close();
}
