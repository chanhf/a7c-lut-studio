// v0.3.11 UI 回归：相机相册放大预览页可直接「选择 / 取消选择」当前照片
// 运行：node test/ui_v038_check.cjs
const { chromium } = require('C:/Users/ccchf/AppData/Local/Doubao/User Data/Profile 2/.doubao/agent_mode/workspace/ui_test_runner/node_modules/playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App/app/src/main/assets/www';
const TEST_DIR = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App/test';
const MOCK_INIT = path.join(TEST_DIR, 'mock_camera_init.js');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.raw': 'application/octet-stream',
  '.bin': 'application/octet-stream', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
};

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}

const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(path.normalize(ROOT)) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(p).pipe(res);
});

async function waitViewerImg(page) {
  await page.waitForFunction(() => {
    const v = document.querySelector('lut-transfer-gallery [data-role="viewer"]');
    const img = v && v.querySelector('[data-role="viewerImg"]');
    return v && !v.hidden && img && !img.hidden && img.complete && img.naturalWidth > 0;
  }, { timeout: 5000 });
}

async function state(page) {
  return page.evaluate(() => {
    const g = document.querySelector('lut-transfer-gallery');
    const v = g.querySelector('[data-role="viewer"]');
    const pick = v.querySelector('[data-role="viewerPick"]');
    return {
      viewerHidden: v.hidden,
      title: v.querySelector('[data-role="viewerTitle"]').textContent.trim(),
      pos: v.querySelector('[data-role="viewerPos"]').textContent.trim(),
      pickText: pick ? pick.textContent.trim() : '',
      pressed: pick ? pick.getAttribute('aria-pressed') : '',
      pickSelectedClass: pick ? pick.classList.contains('is-selected') : false,
      selectedIds: [...g.querySelectorAll('.lut-photo-card.sel')].map((c) => c.dataset.id).sort(),
      cardPickPressed: Object.fromEntries([...g.querySelectorAll('.lut-photo-card')].map((c) => [c.dataset.id, c.querySelector('.lut-pick')?.getAttribute('aria-pressed')])),
      count: g.querySelector('[data-role="count"]')?.textContent.trim() || '',
      dlSel: g.querySelector('[data-role="dlSel"]')?.textContent.trim() || '',
    };
  });
}

(async () => {
  await new Promise((r) => server.listen(8780, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: EDGE, headless: true,
    args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
  });
  const context = await browser.newContext({ viewport: { width: 420, height: 900 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const previewB64 = fs.readFileSync(path.join(TEST_DIR, 'monitor_stock_preview.jpg')).toString('base64');
  await page.addInitScript((b64) => { window.__MOCK_PREVIEW_B64__ = b64; }, previewB64);
  await page.addInitScript({ path: MOCK_INIT });
  await page.goto('http://127.0.0.1:8780/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.waitForTimeout(120);
  await page.click('[data-page="transfer"] [data-open="transfer-connect"]');
  await page.waitForSelector('lut-transfer-connect [data-role="connect"]', { state: 'visible' });
  await page.click('lut-transfer-connect [data-role="connect"]');
  await page.waitForFunction(() => {
    const g = document.querySelector('lut-transfer-gallery');
    return g && g.querySelectorAll('.lut-photo-card').length === 3
      && g.querySelector('[data-role="reading"]')?.hidden === true;
  }, { timeout: 15000 });
  await page.waitForTimeout(200);

  // 打开放大预览
  await page.click('lut-transfer-gallery .lut-photo-card[data-id="DSC09836"] .lut-photo-thumb');
  await waitViewerImg(page);
  let s = await state(page);
  check('放大预览页显示「选择」按钮，初始未选',
    !s.viewerHidden && s.title === 'DSC09836.JPG' && s.pickText === '选择' && s.pressed === 'false' && !s.pickSelectedClass && s.selectedIds.length === 0,
    JSON.stringify({ pick: s.pickText, pressed: s.pressed, selected: s.selectedIds }));

  // 点选择：保持预览打开、按钮变为已选、卡片与工具栏同步
  await page.click('lut-transfer-gallery [data-role="viewerPick"]');
  await page.waitForTimeout(80);
  s = await state(page);
  check('点击「选择」选中当前照片且不关闭预览',
    !s.viewerHidden && s.pickText === '已选 ✓' && s.pressed === 'true' && s.pickSelectedClass
    && s.selectedIds.join(',') === 'DSC09836' && s.cardPickPressed.DSC09836 === 'true'
    && /已选 1 张/.test(s.count) && /下载所选/.test(s.dlSel),
    JSON.stringify({ viewer: s.viewerHidden, pick: s.pickText, selected: s.selectedIds, count: s.count, dlSel: s.dlSel }));

  // 下一张：按钮状态跟随当前照片（未选）
  await page.click('lut-transfer-gallery [data-role="viewerNext"]');
  await page.waitForFunction(() => document.querySelector('lut-transfer-gallery [data-role="viewerTitle"]').textContent.trim() === 'DSC09837.JPG', { timeout: 4000 });
  await waitViewerImg(page);
  s = await state(page);
  check('切到下一张未选照片时按钮恢复为「选择」',
    s.title === 'DSC09837.JPG' && s.pickText === '选择' && s.pressed === 'false' && s.selectedIds.join(',') === 'DSC09836',
    JSON.stringify({ title: s.title, pick: s.pickText, selected: s.selectedIds }));

  await page.click('lut-transfer-gallery [data-role="viewerPick"]');
  await page.waitForTimeout(80);
  s = await state(page);
  check('在下一张照片上选择后累计已选 2 张',
    s.pickText === '已选 ✓' && s.selectedIds.join(',') === 'DSC09836,DSC09837' && /已选 2 张/.test(s.count),
    JSON.stringify({ pick: s.pickText, selected: s.selectedIds, count: s.count }));

  // 返回上一张：按钮应反映其已选状态；再点一次取消选择
  await page.click('lut-transfer-gallery [data-role="viewerPrev"]');
  await page.waitForFunction(() => document.querySelector('lut-transfer-gallery [data-role="viewerTitle"]').textContent.trim() === 'DSC09836.JPG', { timeout: 4000 });
  await waitViewerImg(page);
  s = await state(page);
  check('返回已选照片时按钮显示「已选 ✓」', s.pickText === '已选 ✓' && s.pressed === 'true', `${s.pickText} / ${s.pressed}`);
  await page.click('lut-transfer-gallery [data-role="viewerPick"]');
  await page.waitForTimeout(80);
  s = await state(page);
  check('再次点击可取消选择当前照片',
    !s.viewerHidden && s.pickText === '选择' && s.pressed === 'false' && s.selectedIds.join(',') === 'DSC09837' && /已选 1 张/.test(s.count),
    JSON.stringify({ pick: s.pickText, selected: s.selectedIds, count: s.count }));

  // 关闭预览：选择保留在相册工具栏
  await page.click('lut-transfer-gallery [data-role="viewerClose"]');
  await page.waitForTimeout(150);
  s = await state(page);
  check('关闭预览后相册保留选择并可直接批量下载',
    s.viewerHidden && s.selectedIds.join(',') === 'DSC09837' && /已选 1 张/.test(s.count) && /下载所选/.test(s.dlSel) && !/disabled$/.test(s.dlSel),
    JSON.stringify({ hidden: s.viewerHidden, selected: s.selectedIds, count: s.count, dlSel: s.dlSel }));

  await page.click('lut-transfer-gallery .lut-photo-card[data-id="DSC09836"] .lut-photo-thumb');
  await waitViewerImg(page);
  await page.click('lut-transfer-gallery [data-role="viewerPick"]');
  await page.waitForTimeout(80);
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v038_viewer_select.png') });
  check('放大预览截图已保存且无错误', errors.length === 0, errors.join(' | '));

  await context.close();
  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });