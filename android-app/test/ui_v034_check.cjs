// v0.3.4 UI 回归：相机相册缩略图点击放大预览（LRG→SM→TN、2×、上下张、关闭/Esc/返回键、勾选不触发预览）
// 运行：node test/ui_v034_check.cjs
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

async function viewerState(page) {
  return page.evaluate(() => {
    const g = document.querySelector('lut-transfer-gallery');
    const v = g.querySelector('[data-role="viewer"]');
    const stage = v.querySelector('[data-role="viewerStage"]');
    const img = v.querySelector('[data-role="viewerImg"]');
    return {
      hidden: v.hidden,
      title: v.querySelector('[data-role="viewerTitle"]').textContent.trim(),
      sub: v.querySelector('[data-role="viewerSub"]').textContent.trim(),
      pos: v.querySelector('[data-role="viewerPos"]').textContent.trim(),
      tip: v.querySelector('[data-role="viewerTip"]').textContent.trim(),
      prevDisabled: v.querySelector('[data-role="viewerPrev"]').disabled,
      nextDisabled: v.querySelector('[data-role="viewerNext"]').disabled,
      magnified: stage.classList.contains('is-magnified'),
      imgHidden: img.hidden,
      imgSrc: (img.getAttribute('src') || '').slice(0, 32),
      imgNaturalW: img.naturalWidth,
      imgW: img.clientWidth,
      stageW: stage.clientWidth,
      lock: document.body.classList.contains('lut-zoom-lock'),
      selected: g.querySelectorAll('.lut-photo-card.sel').length,
      subVisible: !document.querySelector('[data-page="transfer"] [data-body="transfer"]').hidden,
      subTitle: document.querySelector('[data-page="transfer"] [data-subtitle]')?.textContent.trim(),
    };
  });
}

(async () => {
  await new Promise((r) => server.listen(8774, '127.0.0.1', r));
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
  await page.goto('http://127.0.0.1:8774/index.html', { waitUntil: 'load' });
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
  await page.waitForFunction(() => document.querySelectorAll('lut-transfer-gallery .lut-photo-thumb img.is-loaded').length === 3, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(300);

  const desc = await page.evaluate(() => document.querySelector('lut-transfer-gallery .lut-panel-desc')?.textContent.trim());
  check('相册说明已改为点击放大预览 + 右上角勾选', /放大预览/.test(desc) && /右上角 ✓ 选择/.test(desc), desc);

  // 1. 点击缩略图打开放大预览；不会改变选择状态
  await page.click('lut-transfer-gallery .lut-photo-card[data-id="DSC09836"] .lut-photo-thumb');
  await waitViewerImg(page);
  let s = await viewerState(page);
  check('点击缩略图打开全屏放大预览（不触发多选）',
    !s.hidden && s.selected === 0 && s.lock && /^data:image\/jpeg/.test(s.imgSrc) && s.imgNaturalW > 0,
    JSON.stringify({ hidden: s.hidden, selected: s.selected, lock: s.lock, src: s.imgSrc }));
  check('预览标题/日期/张数/上下张按钮正确',
    s.title === 'DSC09836.JPG' && s.sub.includes('2026-12-21') && s.sub.includes('JPG') && s.sub.includes('RAW')
    && s.pos === '1 / 3' && s.prevDisabled === true && s.nextDisabled === false,
    JSON.stringify({ title: s.title, sub: s.sub, pos: s.pos, prev: s.prevDisabled, next: s.nextDisabled }));
  let httpLog = await page.evaluate(() => (window.__mockLog || []).filter((x) => x.kind === 'http').map((x) => x.url));
  check('放大预览优先请求机身 LRG 大图（而非 TN 缩略图）',
    httpLog.some((u) => /\/LRG_DSC09836\.JPG/.test(u)),
    httpLog.filter((u) => /64321\//.test(u)).join(' | '));
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v034_viewer_mobile.png') });

  // 2. 点击图片切换 2× 放大 / 恢复
  await page.click('lut-transfer-gallery [data-role="viewerImg"]');
  await page.waitForTimeout(80);
  s = await viewerState(page);
  check('点击图片进入 2× 放大并显示恢复提示',
    s.magnified && s.tip.includes('恢复适应屏幕') && s.imgW > s.stageW,
    JSON.stringify({ magnified: s.magnified, tip: s.tip, imgW: s.imgW, stageW: s.stageW }));
  await page.click('lut-transfer-gallery [data-role="viewerImg"]');
  await page.waitForTimeout(60);
  s = await viewerState(page);
  check('再次点击图片恢复适应屏幕', !s.magnified && s.tip.includes('2×') && s.imgW <= s.stageW,
    JSON.stringify({ magnified: s.magnified, tip: s.tip, imgW: s.imgW, stageW: s.stageW }));

  // 3. 下一张 / 上一张：LRG → LRG → SM
  await page.click('lut-transfer-gallery [data-role="viewerNext"]');
  await page.waitForFunction(() => document.querySelector('lut-transfer-gallery [data-role="viewerTitle"]').textContent.trim() === 'DSC09837.JPG', { timeout: 4000 });
  await waitViewerImg(page);
  s = await viewerState(page);
  check('下一张切到 DSC09837.JPG（2 / 3，上一张可用）',
    !s.hidden && s.title === 'DSC09837.JPG' && s.pos === '2 / 3' && s.prevDisabled === false && s.nextDisabled === false,
    JSON.stringify({ title: s.title, pos: s.pos, prev: s.prevDisabled, next: s.nextDisabled }));

  await page.click('lut-transfer-gallery [data-role="viewerNext"]');
  await page.waitForFunction(() => document.querySelector('lut-transfer-gallery [data-role="viewerTitle"]').textContent.trim() === 'DSC09835.JPG', { timeout: 4000 });
  await waitViewerImg(page);
  s = await viewerState(page);
  check('下一张切到 DSC09835.JPG（3 / 3，下一张禁用）',
    !s.hidden && s.title === 'DSC09835.JPG' && s.pos === '3 / 3' && s.nextDisabled === true && s.prevDisabled === false,
    JSON.stringify({ title: s.title, pos: s.pos, prev: s.prevDisabled, next: s.nextDisabled }));
  httpLog = await page.evaluate(() => (window.__mockLog || []).filter((x) => x.kind === 'http').map((x) => x.url));
  check('无 LRG 时回退 SM 预览资源（DSC09835 有 SM+TN）',
    httpLog.some((u) => /\/LRG_DSC09837\.JPG/.test(u)) && httpLog.some((u) => /\/SM_DSC09835\.JPG/.test(u))
    && !httpLog.some((u) => /\/LRG_DSC09835\.JPG/.test(u)),
    httpLog.filter((u) => /DSC09835|DSC09837/.test(u)).join(' | '));

  await page.click('lut-transfer-gallery [data-role="viewerPrev"]');
  await page.waitForFunction(() => document.querySelector('lut-transfer-gallery [data-role="viewerTitle"]').textContent.trim() === 'DSC09837.JPG', { timeout: 4000 });
  await waitViewerImg(page);
  s = await viewerState(page);
  check('上一张可返回 DSC09837.JPG（2 / 3）', s.pos === '2 / 3' && s.title === 'DSC09837.JPG', `${s.pos} · ${s.title}`);

  // 4. 关闭按钮：退出预览并解锁页面，仍留在相机相册
  await page.click('lut-transfer-gallery [data-role="viewerClose"]');
  await page.waitForTimeout(150);
  s = await viewerState(page);
  check('关闭按钮退出预览、解除滚动锁定且仍在相机相册',
    s.hidden && !s.lock && s.subVisible && s.subTitle === '相机相册' && s.selected === 0,
    JSON.stringify({ hidden: s.hidden, lock: s.lock, subVisible: s.subVisible, subTitle: s.subTitle }));

  // 5. Esc 关闭（只关预览，不会被全局 Esc 返回键再退一层）
  await page.click('lut-transfer-gallery .lut-photo-card[data-id="DSC09836"] .lut-photo-thumb');
  await waitViewerImg(page);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  s = await viewerState(page);
  check('Esc 可关闭预览并留在相机相册', s.hidden && !s.lock && s.subVisible && s.subTitle === '相机相册',
    JSON.stringify({ hidden: s.hidden, lock: s.lock, subVisible: s.subVisible, subTitle: s.subTitle }));

  // 6. 键盘 Enter 打开、方向键切换
  await page.focus('lut-transfer-gallery .lut-photo-card[data-id="DSC09836"] .lut-photo-thumb');
  await page.keyboard.press('Enter');
  await waitViewerImg(page);
  s = await viewerState(page);
  check('缩略图聚焦后 Enter 也可打开预览', !s.hidden && s.title === 'DSC09836.JPG', `${s.hidden} · ${s.title}`);
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('lut-transfer-gallery [data-role="viewerTitle"]').textContent.trim() === 'DSC09837.JPG', { timeout: 4000 });
  await waitViewerImg(page);
  s = await viewerState(page);
  check('方向键 → 切换到下一张', s.title === 'DSC09837.JPG' && s.pos === '2 / 3', `${s.title} · ${s.pos}`);

  // 7. Android 返回键等价：history.back() 先关闭预览，不退出相册
  await page.evaluate(() => history.back());
  await page.waitForTimeout(180);
  s = await viewerState(page);
  check('返回键等价操作先关闭预览且不离开相册',
    s.hidden && !s.lock && s.subVisible && s.subTitle === '相机相册',
    JSON.stringify({ hidden: s.hidden, lock: s.lock, subVisible: s.subVisible, subTitle: s.subTitle }));

  // 8. 右上角勾选只负责多选，不打开预览
  await page.click('lut-transfer-gallery .lut-photo-card[data-id="DSC09836"] .lut-pick');
  await page.click('lut-transfer-gallery .lut-photo-card[data-id="DSC09837"] .lut-pick');
  await page.waitForTimeout(80);
  s = await viewerState(page);
  const picks = await page.evaluate(() => [...document.querySelectorAll('lut-transfer-gallery .lut-photo-card')].map((c) => ({
    id: c.dataset.id,
    sel: c.classList.contains('sel'),
    pressed: c.querySelector('.lut-pick')?.getAttribute('aria-pressed'),
  })));
  check('右上角勾选可多选且不会打开放大预览',
    s.hidden && s.selected === 2 && picks.every((p) => p.sel === (p.id === 'DSC09836' || p.id === 'DSC09837') && p.pressed === (p.sel ? 'true' : 'false')),
    JSON.stringify({ hidden: s.hidden, selected: s.selected, picks }));

  check('无 pageerror / console.error', errors.length === 0, errors.join(' | '));

  await context.close();
  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });