// v0.3.20 回归：滤镜包/曲线删除确认改为屏幕居中弹窗；放大预览左上角改为「对比」按钮
// 运行：node test/ui_v046_modal_compare_check.cjs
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

async function modalMetrics(page, selector) {
  return page.evaluate((sel) => {
    const overlay = document.querySelector(sel);
    if (!overlay) return { found: false };
    const dialog = overlay.querySelector('.lut-confirm-dialog');
    const title = overlay.querySelector('[data-role="confirmTitle"]')?.textContent.trim() || '';
    const text = overlay.querySelector('[data-role="confirmText"]')?.textContent.trim() || '';
    const yes = overlay.querySelector('[data-role="confirmYes"]');
    const no = overlay.querySelector('[data-role="confirmNo"]');
    const or = overlay.getBoundingClientRect();
    const dr = dialog ? dialog.getBoundingClientRect() : { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
    const cs = getComputedStyle(overlay);
    const yr = yes ? yes.getBoundingClientRect() : { width: 0, height: 0 };
    const nr = no ? no.getBoundingClientRect() : { width: 0, height: 0 };
    return {
      found: true,
      hidden: overlay.hidden,
      position: cs.position,
      display: cs.display,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      overlay: { left: Math.round(or.left), top: Math.round(or.top), w: Math.round(or.width), h: Math.round(or.height) },
      centerDx: Math.abs((dr.left + dr.right) / 2 - window.innerWidth / 2),
      centerDy: Math.abs((dr.top + dr.bottom) / 2 - window.innerHeight / 2),
      dialogW: Math.round(dr.width),
      dialogH: Math.round(dr.height),
      title,
      text,
      yesText: yes?.textContent.trim() || '',
      noText: no?.textContent.trim() || '',
      yesVisible: yr.width > 0 && yr.height > 0,
      noVisible: nr.width > 0 && nr.height > 0,
      role: dialog?.getAttribute('role') || '',
      ariaModal: dialog?.getAttribute('aria-modal') || '',
    };
  }, selector);
}

(async () => {
  await new Promise((r) => server.listen(8786, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript({ path: MOCK_INIT });
  await page.goto('http://127.0.0.1:8786/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.waitForTimeout(120);

  // 准备本地包
  await page.evaluate(async () => {
    const packs = await import('/js/core/packs.js');
    const raw = new Uint8Array(await (await fetch('./assets/default-18.bin')).arrayBuffer());
    await packs.importPackBytes('PackMod.bin', raw, { overwrite: true });
    await packs.importPackBytes('PackCurve.bin', raw, { overwrite: true });
    await packs.importPackBytes('demo.bin', raw, { overwrite: true });
    const { store } = await import('/js/core/store.js');
    store.selectPack('local:PackMod');
  });

  // 1) 本地滤镜包删除确认：居中弹窗 + 按钮 + 取消/ESC/点遮罩关闭
  await page.click('.lut-tab[data-tab="lut"]');
  await page.click('[data-page="lut"] [data-open="local"]');
  await page.waitForSelector('lut-local-packs');
  await page.waitForTimeout(100);
  await page.click('lut-local-packs .lut-pack.is-active [data-action="delete"]');
  await page.waitForSelector('lut-local-packs [data-role="confirm"]:not([hidden])');
  let m = await modalMetrics(page, 'lut-local-packs [data-role="confirm"]');
  check('本地包删除确认是屏幕居中固定弹窗',
    !m.hidden && m.position === 'fixed' && m.display === 'flex' && m.centerDx <= 2 && m.centerDy <= 2
      && m.overlay.w === m.viewport.w && m.overlay.h === m.viewport.h
      && m.title === '删除本地滤镜包' && /再次确认删除本地包「PackMod」/.test(m.text)
      && m.yesText === '确认删除' && m.noText === '取消' && m.yesVisible && m.noVisible
      && m.role === 'alertdialog' && m.ariaModal === 'true',
    JSON.stringify(m));
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v046_delete_modal.png'), fullPage: true });

  await page.tap('lut-local-packs [data-role="confirmNo"]');
  await page.waitForTimeout(80);
  let localHidden = await page.evaluate(() => ({
    hidden: document.querySelector('lut-local-packs [data-role="confirm"]').hidden,
    packs: [...document.querySelectorAll('lut-local-packs .lut-pack-name')].map((x) => x.textContent.trim()),
  }));
  check('点取消关闭弹窗且不删除本地包', localHidden.hidden && localHidden.packs.includes('PackMod'), JSON.stringify(localHidden));

  await page.click('lut-local-packs .lut-pack.is-active [data-action="delete"]');
  await page.waitForSelector('lut-local-packs [data-role="confirm"]:not([hidden])');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  let escHidden = await page.evaluate(() => document.querySelector('lut-local-packs [data-role="confirm"]').hidden);
  check('Esc 可关闭删除确认弹窗', escHidden, String(escHidden));

  await page.click('lut-local-packs .lut-pack.is-active [data-action="delete"]');
  await page.waitForSelector('lut-local-packs [data-role="confirm"]:not([hidden])');
  await page.mouse.click(4, 4);
  await page.waitForTimeout(80);
  let backdropHidden = await page.evaluate(() => document.querySelector('lut-local-packs [data-role="confirm"]').hidden);
  check('点击遮罩空白区域可关闭删除确认弹窗', backdropHidden, String(backdropHidden));

  // 2) 本地曲线删除确认：居中弹窗 + 确认后删除
  await page.evaluate(async () => {
    const { store } = await import('/js/core/store.js');
    store.selectPack('local:PackCurve');
  });
  await page.waitForTimeout(100);
  await page.click('lut-local-packs .lut-pack.is-active [data-action="managePack"]');
  await page.waitForSelector('lut-local-packs .lut-look-manage-row');
  await page.click('lut-local-packs .lut-look-manage-row:nth-child(2) [data-action="deleteLook"]');
  await page.waitForSelector('lut-local-packs [data-role="confirm"]:not([hidden])');
  m = await modalMetrics(page, 'lut-local-packs [data-role="confirm"]');
  check('本地曲线删除确认是屏幕居中弹窗并显示标题/曲线信息',
    !m.hidden && m.position === 'fixed' && m.centerDx <= 2 && m.centerDy <= 2
      && m.title === '删除曲线' && /再次确认删除「PackCurve」里的曲线「PT」/.test(m.text)
      && m.yesText === '确认删除' && m.dialogW <= m.viewport.w - 20,
    JSON.stringify(m));
  await page.tap('lut-local-packs [data-role="confirmYes"]');
  await page.waitForFunction(() => document.querySelectorAll('lut-local-packs .lut-look-manage-row').length === 17, { timeout: 6000 });
  check('本地曲线删除弹窗确认后删除成功、弹窗关闭',
    await page.evaluate(() => document.querySelectorAll('lut-local-packs .lut-look-manage-row').length === 17
      && document.querySelector('lut-local-packs [data-role="confirm"]').hidden), '');

  // 3) 相机整包删除 / 曲线删除确认：居中弹窗
  await page.evaluate(async () => {
    const raw = new Uint8Array(await (await fetch('./assets/default-18.bin')).arrayBuffer());
    let bin = '';
    for (let i = 0; i < raw.length; i += 1) bin += String.fromCharCode(raw[i]);
    window.__mockState.cameraPackBytes.demo = btoa(bin);
    const { store } = await import('/js/core/store.js');
    store.selectPack('local:demo');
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
  await page.click('lut-camera .lut-cam-row [data-action="delete"]');
  await page.waitForSelector('lut-camera [data-role="confirm"]:not([hidden])');
  m = await modalMetrics(page, 'lut-camera [data-role="confirm"]');
  check('相机滤镜包删除确认是屏幕居中弹窗',
    !m.hidden && m.position === 'fixed' && m.centerDx <= 2 && m.centerDy <= 2
      && m.title === '删除相机 LUT 包' && /删除整包/.test(m.text) && m.yesText === '确认删除',
    JSON.stringify(m));
  await page.tap('lut-camera [data-role="confirmNo"]');
  await page.waitForTimeout(80);
  await page.click('lut-camera [data-role="manage"]');
  await page.waitForFunction(() => {
    const item = document.querySelector('lut-camera .lut-cam-item.is-managed');
    return item && item.querySelectorAll('.lut-cam-look-row').length === 18;
  }, { timeout: 8000 });
  await page.click('lut-camera .lut-cam-item.is-managed .lut-cam-look-row:nth-child(2) [data-action="deleteLook"]');
  await page.waitForSelector('lut-camera [data-role="confirm"]:not([hidden])');
  m = await modalMetrics(page, 'lut-camera [data-role="confirm"]');
  check('相机曲线删除确认是屏幕居中弹窗',
    !m.hidden && m.position === 'fixed' && m.centerDx <= 2 && m.centerDy <= 2
      && m.title === '删除相机曲线' && /第 2 条/.test(m.text) && /写回相机 SD 卡/.test(m.text),
    JSON.stringify(m));
  await page.tap('lut-camera [data-role="confirmNo"]');
  await page.waitForTimeout(80);

  // 4) 放大预览左上角「对比」按钮
  await page.click('[data-page="lut"] [data-back]');
  await page.waitForTimeout(80);
  await page.click('[data-page="lut"] [data-open="preview"]');
  await page.waitForFunction(() => {
    const p = document.querySelector('lut-preview');
    return p && p._hasDrawn && p._width > 0;
  }, { timeout: 60000 });
  await page.waitForTimeout(300);
  await page.locator('lut-preview canvas').click();
  await page.waitForFunction(() => document.querySelector('lut-preview')._zoomOpen === true, { timeout: 5000 });
  const z0 = await page.evaluate(() => {
    const p = document.querySelector('lut-preview');
    const b = p.querySelector('[data-role="zoomCompare"]');
    const r = b.getBoundingClientRect();
    return {
      text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed'),
      left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height),
      open: p._zoomOpen, oldLabel: !!p.querySelector('[data-role="zoomFilter"]'),
      stageTag: p.querySelector('[data-role="stageTag"]').textContent.trim(),
    };
  });
  check('放大预览左上角显示曲线名（同外层标签，非旧滤镜标签）',
    z0.text === z0.stageTag && z0.text !== '对比' && z0.pressed === 'false' && z0.left <= 20 && z0.top <= 60 && z0.w >= 44 && z0.h >= 28 && z0.open && !z0.oldLabel,
    JSON.stringify(z0));
  await page.tap('lut-preview [data-role="zoomCompare"]');
  await page.waitForTimeout(120);
  const z1 = await page.evaluate(async () => {
    const p = document.querySelector('lut-preview');
    const { store } = await import('/js/core/store.js');
    return {
      compare: !!store.compare, open: p._zoomOpen,
      text: p.querySelector('[data-role="zoomCompare"]').textContent.trim(),
      pressed: p.querySelector('[data-role="zoomCompare"]').getAttribute('aria-pressed'),
      active: p.querySelector('[data-role="zoomCompare"]').classList.contains('is-on'),
      tag: p.querySelector('[data-role="stageTag"]').textContent.trim(),
    };
  });
  check('点击放大页左上角开启原图对比（显示「原图」）且不关闭放大',
    z1.compare && z1.open && z1.text === '原图' && z1.pressed === 'true' && z1.active && z1.tag === '原图',
    JSON.stringify(z1));
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v046_zoom_compare.png'), fullPage: false });
  await page.waitForTimeout(380);
  await page.tap('lut-preview [data-role="zoomCompare"]');
  await page.waitForTimeout(120);
  const z2 = await page.evaluate(async () => {
    const p = document.querySelector('lut-preview');
    const { store } = await import('/js/core/store.js');
    return {
      compare: !!store.compare, open: p._zoomOpen,
      text: p.querySelector('[data-role="zoomCompare"]').textContent.trim(),
      pressed: p.querySelector('[data-role="zoomCompare"]').getAttribute('aria-pressed'),
      stageTag: p.querySelector('[data-role="stageTag"]').textContent.trim(),
    };
  });
  check('再次点击关闭对比，恢复曲线名且仍在放大层',
    !z2.compare && z2.open && z2.text === z2.stageTag && z2.text !== '原图' && z2.pressed === 'false', JSON.stringify(z2));
  await page.tap('lut-preview [data-role="zoomClose"]');
  await page.waitForFunction(() => document.querySelector('lut-preview')._zoomOpen === false, { timeout: 5000 });

  check('弹窗与放大对比场景无 pageerror / console.error',
    errors.filter((e) => !/Failed to load resource|mock: no route/.test(e)).length === 0, errors.join(' | '));

  await context.close();
  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); try { server.close(); } catch (_) {} process.exit(1); });
