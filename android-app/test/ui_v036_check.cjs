// v0.3.6 UI 回归：JPG/RAW 独占格式视图（名称/徽标/下载按钮/批量格式）+ 日期目录边读边即时列出
// 运行：node test/ui_v036_check.cjs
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

async function galleryState(page) {
  return page.evaluate(() => {
    const g = document.querySelector('lut-transfer-gallery');
    const cards = [...g.querySelectorAll('.lut-photo-card')].map((c) => ({
      id: c.dataset.id,
      name: c.querySelector('.lut-photo-name')?.textContent.trim() || '',
      mode: c.dataset.formatMode || '',
      badges: [...c.querySelectorAll('.lut-tag')].map((x) => x.textContent.trim()),
      actions: [...c.querySelectorAll('[data-dl]')].map((x) => x.dataset.dl),
    }));
    return {
      cards,
      names: cards.map((c) => c.name),
      kindOn: g.querySelector('[data-role="kindSeg"] button.on')?.dataset.kind || '',
      fmtOn: g.querySelector('[data-role="fmtSeg"] button.on')?.dataset.mode || '',
      dlSel: g.querySelector('[data-role="dlSel"]')?.textContent.trim() || '',
      dateValue: g.querySelector('[data-role="dateMenu"]')?.value || '',
      dates: [...g.querySelectorAll('[data-role="dateMenu"] option')].map((e) => e.textContent.trim()),
      empty: g.querySelector('.lut-photo-grid .lut-empty p')?.textContent.trim() || '',
      readingVisible: g.querySelector('[data-role="reading"]') ? !g.querySelector('[data-role="reading"]').hidden : false,
    };
  });
}

async function waitViewerImg(page) {
  await page.waitForFunction(() => {
    const v = document.querySelector('lut-transfer-gallery [data-role="viewer"]');
    const img = v && v.querySelector('[data-role="viewerImg"]');
    return v && !v.hidden && img && !img.hidden && img.complete && img.naturalWidth > 0;
  }, { timeout: 5000 });
}

(async () => {
  await new Promise((r) => server.listen(8776, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: EDGE, headless: true,
    args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
  });

  // ============ A. 只选 JPG / 只选 RAW：卡片独占格式 + 批量下载同步 ============
  {
    const context = await browser.newContext({ viewport: { width: 420, height: 900 }, locale: 'zh-CN' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    const previewB64 = fs.readFileSync(path.join(TEST_DIR, 'monitor_stock_preview.jpg')).toString('base64');
    await page.addInitScript((b64) => { window.__MOCK_ARW_ONLY__ = true; window.__MOCK_PREVIEW_B64__ = b64; }, previewB64);
    await page.addInitScript({ path: MOCK_INIT });
    await page.goto('http://127.0.0.1:8776/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
    await page.waitForTimeout(120);
    await page.click('[data-page="transfer"] [data-open="transfer-connect"]');
    await page.waitForSelector('lut-transfer-connect [data-role="connect"]', { state: 'visible' });
    await page.click('lut-transfer-connect [data-role="connect"]');
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return g && g.querySelectorAll('.lut-photo-card').length === 4
        && g.querySelector('[data-role="reading"]')?.hidden === true;
    }, { timeout: 15000 });
    await page.waitForTimeout(180);

    // JPG 视图
    await page.click('lut-transfer-gallery [data-role="kindSeg"] [data-kind="jpg"]');
    await page.waitForTimeout(100);
    let s = await galleryState(page);
    check('JPG 视图：只保留 JPG 名称/徽标/下载按钮，批量格式自动切到 JPG',
      s.kindOn === 'jpg' && s.fmtOn === 'jpg'
      && s.cards.length === 3
      && s.cards.every((c) => c.mode === 'jpg' && /\.JPG$/.test(c.name) && c.badges.join('+') === 'JPG' && c.actions.join('+') === 'jpg')
      && s.cards.every((c) => c.id !== 'DSC09834'),
      JSON.stringify(s.cards));

    // JPG 视图下预览标题/标记只显示 JPG
    await page.click('lut-transfer-gallery .lut-photo-card[data-id="DSC09837"] .lut-photo-thumb');
    await waitViewerImg(page);
    const vJpg = await page.evaluate(() => ({
      title: document.querySelector('lut-transfer-gallery [data-role="viewerTitle"]').textContent.trim(),
      sub: document.querySelector('lut-transfer-gallery [data-role="viewerSub"]').textContent.trim(),
    }));
    check('JPG 视图预览标题为 .JPG 且副标题只标 JPG',
      vJpg.title === 'DSC09837.JPG' && /· JPG$/.test(vJpg.sub), JSON.stringify(vJpg));
    await page.click('lut-transfer-gallery [data-role="viewerClose"]');
    await page.waitForTimeout(120);

    // 选择一张并批量下载，确认只下载 JPG
    await page.click('lut-transfer-gallery .lut-photo-card[data-id="DSC09837"] .lut-pick');
    await page.waitForTimeout(60);
    s = await galleryState(page);
    check('JPG 视图选中后按钮显示「下载所选（JPG）」', s.dlSel === '下载所选（JPG）', s.dlSel);
    await page.click('lut-transfer-gallery [data-role="dlSel"]');
    await page.waitForFunction(() => {
      const b = document.querySelector('lut-transfer-gallery [data-role="batch"]');
      const dl = (window.__mockLog || []).filter((x) => x.kind === 'download');
      return dl.length >= 1 && b && !b.hidden && /本轮下载完成/.test(b.textContent);
    }, { timeout: 10000 });
    let downloads = await page.evaluate(() => (window.__mockLog || []).filter((x) => x.kind === 'download').map((x) => x.fileName));
    check('JPG 视图批量下载只请求 DSC09837.JPG（不下载 ARW）',
      downloads.length === 1 && downloads[0] === 'DSC09837.JPG', downloads.join(','));
    await page.click('lut-transfer-gallery .lut-photo-card[data-id="DSC09837"] .lut-pick');

    // RAW 视图
    await page.click('lut-transfer-gallery [data-role="kindSeg"] [data-kind="raw"]');
    await page.waitForTimeout(100);
    s = await galleryState(page);
    check('RAW 视图：只保留 .ARW 名称/RAW 徽标/RAW 下载按钮，批量格式自动切到 RAW',
      s.kindOn === 'raw' && s.fmtOn === 'raw'
      && s.cards.length === 3
      && s.cards.every((c) => c.mode === 'raw' && /\.ARW$/.test(c.name) && c.badges.join('+') === 'RAW' && c.actions.join('+') === 'raw')
      && s.cards.every((c) => c.id !== 'DSC09836'),
      JSON.stringify(s.cards));

    await page.click('lut-transfer-gallery .lut-photo-card[data-id="DSC09837"] .lut-pick');
    await page.waitForTimeout(60);
    s = await galleryState(page);
    check('RAW 视图选中后按钮显示「下载所选（RAW）」', s.dlSel === '下载所选（RAW）', s.dlSel);
    await page.click('lut-transfer-gallery [data-role="dlSel"]');
    await page.waitForFunction(() => {
      const b = document.querySelector('lut-transfer-gallery [data-role="batch"]');
      const dl = (window.__mockLog || []).filter((x) => x.kind === 'download');
      return dl.length >= 2 && b && !b.hidden && /本轮下载完成/.test(b.textContent) && /成功 1/.test(b.textContent);
    }, { timeout: 10000 });
    downloads = await page.evaluate(() => (window.__mockLog || []).filter((x) => x.kind === 'download').map((x) => x.fileName));
    check('RAW 视图批量下载只请求 DSC09837.ARW（不下载 JPG）',
      downloads.length === 2 && downloads[1] === 'DSC09837.ARW', downloads.join(','));
    await page.click('lut-transfer-gallery .lut-photo-card[data-id="DSC09837"] .lut-pick');

    // 单格式视图里切「下载 J+R」应退出为全部视图，避免只会下一种格式却被限制筛选
    await page.click('lut-transfer-gallery [data-role="fmtSeg"] [data-mode="both"]');
    await page.waitForTimeout(100);
    s = await galleryState(page);
    check('RAW 视图改选下载 J+R 后回到全部视图（双徽标/双按钮、4 张）',
      s.kindOn === 'all' && s.fmtOn === 'both' && s.cards.length === 4
      && s.cards.every((c) => c.mode === 'all' && c.badges.join('+') === 'JPG+RAW' && c.actions.join('+') === 'jpg+raw'),
      `${s.kindOn}/${s.fmtOn} · ${s.cards.length}`);

    await page.screenshot({ path: path.join(TEST_DIR, 'ui_v036_raw_filter.png'), fullPage: true });
    check('A 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // ============ B. 日期目录边读边显示：首批照片出现时全部日期已列出，未读日期可先选 ============
  {
    const context = await browser.newContext({ viewport: { width: 420, height: 900 }, locale: 'zh-CN' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.addInitScript(() => { window.__MOCK_PROGRESSIVE__ = true; });
    await page.addInitScript({ path: MOCK_INIT });
    await page.goto('http://127.0.0.1:8776/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
    await page.waitForTimeout(120);
    await page.click('[data-page="transfer"] [data-open="transfer-connect"]');
    await page.waitForSelector('lut-transfer-connect [data-role="connect"]', { state: 'visible' });
    await page.click('lut-transfer-connect [data-role="connect"]');

    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return g && g.querySelectorAll('.lut-photo-card').length === 1
        && g.querySelector('[data-role="reading"]') && !g.querySelector('[data-role="reading"]').hidden;
    }, { timeout: 5000 });
    let s = await galleryState(page);
    check('首批照片刚显示时，日期下拉已直接列出全部 3 个日期并显示张数',
      s.readingVisible === true
      && s.dates.join(' | ') === '全部日期（3 张） | 2026-12-21（1 张） | 2026-12-20（1 张） | 2026-12-19（1 张）',
      `${s.dates.join(' | ')} · reading=${s.readingVisible}`);

    // 选择一个还没读到照片的日期：菜单不重置，先显示空状态；只读该日期
    await page.selectOption('lut-transfer-gallery [data-role="dateMenu"]', '2026-12-20');
    await page.evaluate(() => {
      window.__dateOptRef = document.querySelector('lut-transfer-gallery [data-role="dateMenu"] option[value="2026-12-20"]');
    });
    await page.waitForTimeout(60);
    s = await galleryState(page);
    check('读取中先选未读日期 2026-12-20：日期保持选中，暂显示空状态', s.dateValue === '2026-12-20' && s.cards.length === 0 && /没有匹配的照片/.test(s.empty), `${s.dateValue} · ${s.cards.length} · ${s.empty}`);

    // 只读所选日期：2026-12-20 到达后结束读取，不再等 2026-12-19
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      const card = g && g.querySelector('.lut-photo-card[data-id="DSC09837"]');
      return card && /DSC09837\.JPG/.test(card.querySelector('.lut-photo-name')?.textContent || '')
        && g.querySelector('[data-role="reading"]')?.hidden === true;
    }, { timeout: 4000 });
    s = await galleryState(page);
    check('选定日期读取完成后立即显示 DSC09837.JPG，读取横幅收起', s.readingVisible === false && s.names.join(',') === 'DSC09837.JPG', `${s.names.join(',')} · reading=${s.readingVisible}`);

    // 等过 2026-12-19 的 mock 延迟（950ms）：其返回必须被丢弃，不加入列表
    await page.waitForFunction(() => {
      const logs = (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail || ''}`);
      return logs.some((x) => /^dlna:date\.abort:date=2026-12-19 /.test(x));
    }, { timeout: 2500 });
    await page.waitForTimeout(120);
    const after = await page.evaluate(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return {
        dateValue: g.querySelector('[data-role="dateMenu"]')?.value || '',
        sameRef: !!(window.__dateOptRef && document.querySelector('[data-role="dateMenu"] option[value="2026-12-20"]') === window.__dateOptRef),
        dates: [...g.querySelectorAll('[data-role="dateMenu"] option')].map((e) => e.textContent.trim()),
        names: [...g.querySelectorAll('.lut-photo-name')].map((e) => e.textContent.trim()),
        countText: g.querySelector('[data-role="count"]')?.textContent.trim() || '',
        logs: (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail || ''}`),
      };
    });
    check('选定日期后其它日期返回被丢弃：仍只有 2026-12-20 的照片，已读张数共 2 张',
      after.dateValue === '2026-12-20' && after.sameRef === true && after.names.join(',') === 'DSC09837.JPG'
      && /共 2 张/.test(after.countText)
      && after.dates.join(' | ') === '全部日期（3 张） | 2026-12-21（1 张） | 2026-12-20（1 张） | 2026-12-19（1 张）',
      `${after.dateValue} · sameRef=${after.sameRef} · ${after.countText} · ${after.dates.join(' | ')} · ${after.names.join(',')}`);
    check('组件日志记录根目录日期容器即时发布（dates.known count=3 且含张数）',
      after.logs.some((x) => /^dlna:dates\.known:count=3 /.test(x) && /counts=/.test(x)),
      after.logs.filter((x) => /^dlna:dates\.known:/.test(x)).join(' ; '));

    // 之后点选未读日期 2026-12-19：按需只读该日期
    await page.selectOption('lut-transfer-gallery [data-role="dateMenu"]', '2026-12-19');
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      const names = [...g.querySelectorAll('.lut-photo-name')].map((e) => e.textContent.trim());
      return names.join(',') === 'DSC09835.JPG' && g.querySelector('[data-role="reading"]')?.hidden === true;
    }, { timeout: 4000 });
    s = await galleryState(page);
    check('点选未读日期 2026-12-19 后按需读取并显示 DSC09835.JPG', s.dateValue === '2026-12-19' && s.names.join(',') === 'DSC09835.JPG' && /共 3 张/.test(await page.evaluate(() => document.querySelector('lut-transfer-gallery [data-role="count"]').textContent.trim())), `${s.dateValue} · ${s.names.join(',')}`);

    check('B 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // ============ C. 选日期只读该日期：不等待慢日期，已读日期不重复读取 ============
  {
    const context = await browser.newContext({ viewport: { width: 420, height: 900 }, locale: 'zh-CN' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.addInitScript(() => { window.__MOCK_DATE_ONLY__ = true; });
    await page.addInitScript({ path: MOCK_INIT });
    await page.goto('http://127.0.0.1:8776/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
    await page.waitForTimeout(120);
    await page.click('[data-page="transfer"] [data-open="transfer-connect"]');
    await page.waitForSelector('lut-transfer-connect [data-role="connect"]', { state: 'visible' });
    await page.click('lut-transfer-connect [data-role="connect"]');

    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return g && g.querySelectorAll('.lut-photo-card').length === 1
        && g.querySelector('[data-role="reading"]') && !g.querySelector('[data-role="reading"]').hidden;
    }, { timeout: 5000 });
    let s = await galleryState(page);
    check('C：日期一出现就直接显示各日期张数（2026-12-21/20/19 各 1 张，全部 3 张）',
      s.dates.join(' | ') === '全部日期（3 张） | 2026-12-21（1 张） | 2026-12-20（1 张） | 2026-12-19（1 张）',
      s.dates.join(' | '));

    const t0 = Date.now();
    await page.selectOption('lut-transfer-gallery [data-role="dateMenu"]', '2026-12-20');
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      const names = [...g.querySelectorAll('.lut-photo-name')].map((e) => e.textContent.trim());
      return names.join(',') === 'DSC09837.JPG' && g.querySelector('[data-role="reading"]')?.hidden === true;
    }, { timeout: 4000 });
    const elapsed = Date.now() - t0;
    check('C：选 2026-12-20 后只等该日期返回（约 180ms），不等待慢的 2026-12-19（1800ms）',
      elapsed < 1100, `elapsed=${elapsed}ms`);

    // 等慢请求返回并确认被丢弃；mock 日志里 2026-12-19 只发过最初那一次请求（没有翻页/重试）
    await page.waitForFunction(() => {
      const logs = (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail || ''}`);
      return logs.some((x) => /^dlna:date\.abort:date=2026-12-19 /.test(x));
    }, { timeout: 4000 });
    await page.waitForTimeout(150);
    let info = await page.evaluate(() => ({
      browse: (window.__mockLog || []).filter((x) => x.kind === 'browse').map((x) => `${x.cid}@${x.start}`),
      done: (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail || ''}`).filter((x) => /^dlna:date\.done:/.test(x)),
      count: document.querySelector('lut-transfer-gallery [data-role="count"]')?.textContent.trim() || '',
      dates: [...document.querySelectorAll('lut-transfer-gallery [data-role="dateMenu"] option')].map((e) => e.textContent.trim()),
    }));
    check('C：慢日期 2026-12-19 返回被丢弃、没有加入列表，也没有继续请求',
      info.browse.filter((x) => x.startsWith('2026-12-19@')).length === 1
      && !info.done.some((x) => /date=2026-12-19 /.test(x))
      && /共 2 张/.test(info.count)
      && info.dates.join(' | ') === '全部日期（3 张） | 2026-12-21（1 张） | 2026-12-20（1 张） | 2026-12-19（1 张）',
      JSON.stringify(info));

    // 把慢日期改快，点选 2026-12-19 后才读取它；已读的 2026-12-21/20 不再重复请求
    await page.evaluate(() => { window.__MOCK_FAST_19__ = true; });
    await page.selectOption('lut-transfer-gallery [data-role="dateMenu"]', '2026-12-19');
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      const names = [...g.querySelectorAll('.lut-photo-name')].map((e) => e.textContent.trim());
      return names.join(',') === 'DSC09835.JPG' && g.querySelector('[data-role="reading"]')?.hidden === true;
    }, { timeout: 4000 });
    info = await page.evaluate(() => ({
      browse: (window.__mockLog || []).filter((x) => x.kind === 'browse').map((x) => `${x.cid}@${x.start}`),
      timings: (window.__mockLog || []).filter((x) => x.kind === 'browse').map((x) => x.cid),
      logs: (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail || ''}`),
      count: document.querySelector('lut-transfer-gallery [data-role="count"]')?.textContent.trim() || '',
      dates: [...document.querySelectorAll('lut-transfer-gallery [data-role="dateMenu"] option')].map((e) => e.textContent.trim()),
    }));
    check('C：点选未读 2026-12-19 后只读该日期，显示 DSC09835.JPG，全部日期共 3 张',
      info.timings.filter((x) => x === '2026-12-19').length === 2 // 首次被中止的请求 + 这次点选读取
      && info.timings.filter((x) => x === '2026-12-20').length === 1
      && info.timings.filter((x) => x === '2026-12-21').length === 1
      && /共 3 张/.test(info.count)
      && info.logs.some((x) => /^dlna:date\.read\.start:target=2026-12-19$/.test(x))
      && info.dates.join(' | ') === '全部日期（3 张） | 2026-12-21（1 张） | 2026-12-20（1 张） | 2026-12-19（1 张）',
      `browse=${info.browse.join(',')} · ${info.count}`);

    // 切回全部日期：3 个日期都已读，不再发 Browse
    const beforeAll = info.timings.length;
    await page.selectOption('lut-transfer-gallery [data-role="dateMenu"]', 'all');
    await page.waitForTimeout(150);
    s = await galleryState(page);
    const afterAll = await page.evaluate(() => (window.__mockLog || []).filter((x) => x.kind === 'browse').length);
    check('C：切回全部日期直接显示已读 3 张，不重复读取任何日期',
      s.dateValue === 'all' && s.names.join(',') === 'DSC09836.JPG,DSC09837.JPG,DSC09835.JPG' && afterAll === beforeAll,
      `${s.names.join(',')} · browse=${beforeAll}->${afterAll}`);

    check('C 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); try { server.close(); } catch (_) {} process.exit(1); });