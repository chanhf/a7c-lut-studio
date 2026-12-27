// v0.3.7 RAW 筛选回归：只读一个纯 JPG 日期时，RAW 视图不能把 JPG 照片筛出来
// 运行：node test/ui_v037_raw_filter_check.cjs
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
  if (!p.startsWith(path.normalize(ROOT)) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(p).pipe(res);
});
async function galleryState(page) {
  return page.evaluate(async () => {
    const g = document.querySelector('lut-transfer-gallery');
    const cards = [...g.querySelectorAll('.lut-photo-card')].map((c) => ({
      id: c.dataset.id,
      name: c.querySelector('.lut-photo-name')?.textContent.trim() || '',
      badges: [...c.querySelectorAll('.lut-tag')].map((x) => x.textContent.trim()),
      actions: [...c.querySelectorAll('[data-dl]')].map((x) => x.dataset.dl),
      mode: c.dataset.formatMode || '',
    }));
    const dlna = await import('./js/core/dlna.js');
    const st = dlna.getTransferState ? dlna.getTransferState() : null;
    return {
      cards,
      names: cards.map((c) => c.name),
      kindOn: g.querySelector('[data-role="kindSeg"] button.on')?.dataset.kind || '',
      fmtOn: g.querySelector('[data-role="fmtSeg"] button.on')?.dataset.mode || '',
      dateValue: g.querySelector('[data-role="dateMenu"]')?.value || '',
      dates: [...g.querySelectorAll('[data-role="dateMenu"] option')].map((e) => e.textContent.trim()),
      empty: g.querySelector('.lut-photo-grid .lut-empty p')?.textContent.trim() || '',
      count: g.querySelector('[data-role="count"]')?.textContent.trim() || '',
      items: st ? st.items.map((x) => ({ id: x.id, stem: x.stem, name: x.name, rawName: x.rawName, hasRaw: x.hasRaw, hasRawEntry: x.hasRawEntry, hasJpg: x.hasJpg, hasJpgEntry: x.hasJpgEntry, rawDerived: x.rawDerived, date: x.date })) : [],
    };
  });
}

(async () => {
  await new Promise((r) => server.listen(8779, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 420, height: 900 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript(() => { window.__MOCK_JPG_ONLY_DATE__ = true; });
  await page.addInitScript({ path: MOCK_INIT });
  await page.goto('http://127.0.0.1:8779/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.waitForTimeout(120);
  await page.click('[data-page="transfer"] [data-open="transfer-connect"]');
  await page.waitForSelector('lut-transfer-connect [data-role="connect"]', { state: 'visible' });
  await page.click('lut-transfer-connect [data-role="connect"]');

  // 根目录一返回日期就选中纯 JPG 日期 2026-12-21；此时慢的 2026-12-20（含 ARW）还在途中
  await page.waitForFunction(() => {
    const g = document.querySelector('lut-transfer-gallery');
    return g && g.querySelectorAll('[data-role="dateMenu"] option').length >= 3;
  }, { timeout: 10000 });
  await page.selectOption('lut-transfer-gallery [data-role="dateMenu"]', '2026-12-21');
  await page.waitForFunction(() => {
    const g = document.querySelector('lut-transfer-gallery');
    return g && g.querySelectorAll('.lut-photo-card').length === 1
      && g.querySelector('[data-role="reading"]')?.hidden === true;
  }, { timeout: 10000 });
  await page.waitForTimeout(150);
  let s = await galleryState(page);
  check('选中纯 JPG 日期后列表中只有 DSC09836.JPG（无显式 ARW 条目，但可猜 ORG RAW）',
    s.dateValue === '2026-12-21' && s.names.join(',') === 'DSC09836.JPG'
    && s.items.length === 1 && s.items[0].hasRaw === true && s.items[0].hasRawEntry === false && s.items[0].rawDerived === true,
    JSON.stringify({ names: s.names, items: s.items }));

  // 旧日期 2026-12-20 的 ARW 在途中被丢弃，不混入当前日期/当前 RAW 筛选
  await page.waitForTimeout(850);
  s = await galleryState(page);
  check('慢日期 2026-12-20 返回后仍被丢弃，列表仍只有 1 张 JPG',
    s.dateValue === '2026-12-21' && s.names.join(',') === 'DSC09836.JPG' && s.items.length === 1,
    JSON.stringify({ names: s.names, items: s.items.length }));

  // 核心：RAW 筛选只认机身明确 ARW 条目，不能把这张纯 JPG 选出来
  await page.click('lut-transfer-gallery [data-role="kindSeg"] [data-kind="raw"]');
  await page.waitForTimeout(120);
  s = await galleryState(page);
  check('纯 JPG 日期切 RAW：不显示 JPG 照片，给出空状态与 0 张计数',
    s.kindOn === 'raw' && s.fmtOn === 'raw' && s.cards.length === 0 && s.names.length === 0
    && /JPG\/RAW 筛选/.test(s.empty) && /当前 RAW 0 张/.test(s.count),
    JSON.stringify({ cards: s.cards, empty: s.empty, count: s.count }));

  // 纯 JPG 日期切 JPG 仍正常显示
  await page.click('lut-transfer-gallery [data-role="kindSeg"] [data-kind="jpg"]');
  await page.waitForTimeout(100);
  s = await galleryState(page);
  check('纯 JPG 日期切 JPG：正常显示 DSC09836.JPG',
    s.kindOn === 'jpg' && s.names.join(',') === 'DSC09836.JPG' && /当前 JPG 1 张/.test(s.count),
    JSON.stringify({ names: s.names, count: s.count }));

  // 再选含 ARW 的日期 2026-12-20：RAW 只显示 DSC09837.ARW，JPG 显示 DSC09837.JPG
  await page.selectOption('lut-transfer-gallery [data-role="dateMenu"]', '2026-12-20');
  await page.waitForFunction(() => {
    const g = document.querySelector('lut-transfer-gallery');
    return g && g.querySelectorAll('.lut-photo-card').length === 1
      && g.querySelector('[data-role="reading"]')?.hidden === true;
  }, { timeout: 10000 });
  await page.waitForTimeout(100);
  s = await galleryState(page);
  check('切换到含 ARW 的日期后 JPG 视图显示 DSC09837.JPG',
    s.dateValue === '2026-12-20' && s.kindOn === 'jpg' && s.names.join(',') === 'DSC09837.JPG',
    JSON.stringify({ names: s.names, items: s.items }));
  await page.click('lut-transfer-gallery [data-role="kindSeg"] [data-kind="raw"]');
  await page.waitForTimeout(100);
  s = await galleryState(page);
  check('含 ARW 的日期切 RAW：只显示 DSC09837.ARW（不含纯 JPG 条目）',
    s.kindOn === 'raw' && s.names.join(',') === 'DSC09837.ARW'
    && s.cards.length === 1 && s.cards[0].badges.join('+') === 'RAW' && s.cards[0].actions.join('+') === 'raw',
    JSON.stringify({ cards: s.cards, count: s.count }));
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v037_raw_filter.png') });

  check('无脚本/控制台错误', errors.length === 0, errors.join(' | '));

  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  await browser.close();
  server.close();
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });