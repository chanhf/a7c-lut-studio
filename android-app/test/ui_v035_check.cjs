// v0.3.5 UI 回归：相机相册 JPG/RAW 格式筛选 + 日期筛选稳定性（边读边选不被重建打断）
// 运行：node test/ui_v035_check.cjs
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
      name: c.querySelector('.lut-photo-name')?.textContent.trim() || '',
      mode: c.dataset.formatMode || '',
      badges: [...c.querySelectorAll('.lut-tag')].map((x) => x.textContent.trim()),
      actions: [...c.querySelectorAll('[data-dl]')].map((x) => x.dataset.dl),
    }));
    return {
      names: cards.map((c) => c.name),
      cards,
      count: g.querySelector('[data-role="count"]')?.textContent.trim() || '',
      kindOn: g.querySelector('[data-role="kindSeg"] button.on')?.dataset.kind || '',
      fmtOn: g.querySelector('[data-role="fmtSeg"] button.on')?.dataset.mode || '',
      dateValue: g.querySelector('[data-role="dateMenu"]')?.value || '',
      dates: [...g.querySelectorAll('[data-role="dateMenu"] option')].map((e) => e.textContent.trim()),
      empty: g.querySelector('.lut-photo-grid .lut-empty p')?.textContent.trim() || '',
      selected: [...g.querySelectorAll('.lut-photo-card.sel')].map((e) => e.dataset.id),
      selAllText: g.querySelector('[data-role="selAll"]')?.textContent.trim() || '',
    };
  });
}

async function selectAllDatesAndNodes(page) {
  return page.evaluate(() => {
    const g = document.querySelector('lut-transfer-gallery');
    return {
      dateValue: g.querySelector('[data-role="dateMenu"]')?.value || '',
      sameRef: !!(window.__dateOptRef && document.querySelector('[data-role="dateMenu"] option[value="2026-12-21"]') === window.__dateOptRef),
      dates: [...g.querySelectorAll('[data-role="dateMenu"] option')].map((e) => e.textContent.trim()),
      names: [...g.querySelectorAll('.lut-photo-name')].map((e) => e.textContent.trim()),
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
  await new Promise((r) => server.listen(8775, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: EDGE, headless: true,
    args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
  });

  // ============ A. 格式筛选 + 日期/预览/多选联动（额外一张仅 ARW 照片） ============
  {
    const context = await browser.newContext({ viewport: { width: 420, height: 900 }, locale: 'zh-CN' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    const previewB64 = fs.readFileSync(path.join(TEST_DIR, 'monitor_stock_preview.jpg')).toString('base64');
    await page.addInitScript((b64) => {
      window.__MOCK_ARW_ONLY__ = true;
      window.__MOCK_PREVIEW_B64__ = b64;
    }, previewB64);
    await page.addInitScript({ path: MOCK_INIT });
    await page.goto('http://127.0.0.1:8775/index.html', { waitUntil: 'load' });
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
    await page.waitForTimeout(250);

    let s = await galleryState(page);
    const kindButtons = await page.evaluate(() => [...document.querySelectorAll('lut-transfer-gallery [data-role="kindSeg"] button')].map((b) => ({ kind: b.dataset.kind, text: b.textContent.trim() })));
    const desc = await page.evaluate(() => document.querySelector('lut-transfer-gallery .lut-panel-desc')?.textContent.trim());
    check('相册说明与格式筛选按钮齐全（全部 / JPG / RAW）',
      /JPG\/RAW 筛选/.test(desc || '') && /选 JPG\/RAW 只显示对应格式与下载按钮/.test(desc || '')
      && kindButtons.map((b) => b.kind).join(',') === 'all,jpg,raw'
      && kindButtons.map((b) => b.text).join(',') === '全部,JPG,RAW',
      `${desc} · ${JSON.stringify(kindButtons)}`);
    check('默认显示全部 4 张且筛选选中「全部」',
      s.kindOn === 'all' && s.names.join(',') === 'DSC09836.JPG,DSC09837.JPG,DSC09835.JPG,DSC09834.ARW'
      && s.cards.every((c) => c.mode === 'all' && c.badges.join('+') === 'JPG+RAW' && c.actions.join('+') === 'jpg+raw'),
      `${s.kindOn} · ${JSON.stringify(s.cards)}`);

    // RAW：只显示机身明确带 ARW 的条目，且卡片只保留 RAW 名称/徽标/下载按钮
    await page.click('lut-transfer-gallery [data-role="kindSeg"] [data-kind="raw"]');
    await page.waitForTimeout(100);
    s = await galleryState(page);
    check('RAW 筛选只显示带 ARW 的照片，并独占显示 .ARW 名称 / RAW 徽标 / RAW 下载按钮',
      s.kindOn === 'raw' && s.fmtOn === 'raw' && s.names.join(',') === 'DSC09837.ARW,DSC09835.ARW,DSC09834.ARW'
      && s.cards.every((c) => c.mode === 'raw' && c.badges.join('+') === 'RAW' && c.actions.join('+') === 'raw')
      && /当前 RAW 3 张/.test(s.count),
      `${s.kindOn}/${s.fmtOn} · ${JSON.stringify(s.cards)} · ${s.count}`);

    // JPG：只显示机身明确带 JPG 的条目，且卡片只保留 JPG 徽标/下载按钮
    await page.click('lut-transfer-gallery [data-role="kindSeg"] [data-kind="jpg"]');
    await page.waitForTimeout(100);
    s = await galleryState(page);
    check('JPG 筛选只显示带 JPG 的照片，并独占显示 JPG 名称 / JPG 徽标 / JPG 下载按钮',
      s.kindOn === 'jpg' && s.fmtOn === 'jpg' && s.names.join(',') === 'DSC09836.JPG,DSC09837.JPG,DSC09835.JPG'
      && s.cards.every((c) => c.mode === 'jpg' && c.badges.join('+') === 'JPG' && c.actions.join('+') === 'jpg')
      && /当前 JPG 3 张/.test(s.count),
      `${s.kindOn}/${s.fmtOn} · ${JSON.stringify(s.cards)} · ${s.count}`);

    // 日期 + 格式组合筛选
    await page.selectOption('lut-transfer-gallery [data-role="dateMenu"]', '2026-12-21');
    await page.waitForTimeout(130);
    s = await galleryState(page);
    check('JPG + 日期 2026-12-21 只显示 DSC09836.JPG',
      s.dateValue === '2026-12-21' && s.names.join(',') === 'DSC09836.JPG' && /当前 JPG 1 张/.test(s.count),
      `${s.dateValue} · ${s.names.join(',')} · ${s.count}`);

    await page.click('lut-transfer-gallery [data-role="kindSeg"] [data-kind="raw"]');
    await page.waitForTimeout(100);
    s = await galleryState(page);
    check('日期保持不变，切 RAW 后该日期无照片并给出空状态提示',
      s.dateValue === '2026-12-21' && s.names.length === 0 && /JPG\/RAW 筛选/.test(s.empty),
      `${s.dateValue} · ${s.names.join(',')} · ${s.empty}`);

    await page.selectOption('lut-transfer-gallery [data-role="dateMenu"]', '2026-12-20');
    await page.waitForTimeout(130);
    s = await galleryState(page);
    check('日期 2026-12-20 + RAW 显示 DSC09837.ARW',
      s.dateValue === '2026-12-20' && s.names.join(',') === 'DSC09837.ARW',
      `${s.dateValue} · ${s.names.join(',')}`);

    await page.selectOption('lut-transfer-gallery [data-role="dateMenu"]', 'all');
    await page.click('lut-transfer-gallery [data-role="kindSeg"] [data-kind="all"]');
    await page.waitForTimeout(100);
    s = await galleryState(page);
    check('重置日期与格式筛选后恢复全部 4 张（双格式徽标与双按钮）',
      s.dateValue === 'all' && s.kindOn === 'all' && s.names.length === 4
      && s.cards.every((c) => c.mode === 'all' && c.badges.join('+') === 'JPG+RAW' && c.actions.join('+') === 'jpg+raw'),
      `${s.dateValue} · ${s.kindOn} · ${JSON.stringify(s.cards)}`);

    // 放大预览只在当前筛选结果内上下张，且 RAW 视图显示 .ARW 标题/RAW 标记
    await page.click('lut-transfer-gallery [data-role="kindSeg"] [data-kind="raw"]');
    await page.waitForTimeout(80);
    await page.click('lut-transfer-gallery .lut-photo-card[data-id="DSC09837"] .lut-photo-thumb');
    await waitViewerImg(page);
    let viewer = await page.evaluate(() => ({
      pos: document.querySelector('lut-transfer-gallery [data-role="viewerPos"]').textContent.trim(),
      title: document.querySelector('lut-transfer-gallery [data-role="viewerTitle"]').textContent.trim(),
      sub: document.querySelector('lut-transfer-gallery [data-role="viewerSub"]').textContent.trim(),
    }));
    check('RAW 筛选下打开预览，张数按筛选结果计且标题/标记为 RAW（1 / 3）',
      viewer.title === 'DSC09837.ARW' && viewer.pos === '1 / 3' && /· RAW$/.test(viewer.sub), JSON.stringify(viewer));
    await page.click('lut-transfer-gallery [data-role="viewerNext"]');
    await page.waitForFunction(() => document.querySelector('lut-transfer-gallery [data-role="viewerTitle"]').textContent.trim() === 'DSC09835.ARW', { timeout: 4000 });
    await waitViewerImg(page);
    await page.click('lut-transfer-gallery [data-role="viewerNext"]');
    await page.waitForFunction(() => document.querySelector('lut-transfer-gallery [data-role="viewerTitle"]').textContent.trim() === 'DSC09834.ARW', { timeout: 4000 });
    await waitViewerImg(page);
    viewer = await page.evaluate(() => ({
      pos: document.querySelector('lut-transfer-gallery [data-role="viewerPos"]').textContent.trim(),
      title: document.querySelector('lut-transfer-gallery [data-role="viewerTitle"]').textContent.trim(),
    }));
    check('预览上下张切到仅 ARW 的 DSC09834.ARW（3 / 3）',
      viewer.title === 'DSC09834.ARW' && viewer.pos === '3 / 3', JSON.stringify(viewer));
    await page.click('lut-transfer-gallery [data-role="viewerClose"]');
    await page.waitForTimeout(150);

    // 全选只作用于当前筛选结果
    await page.click('lut-transfer-gallery [data-role="kindSeg"] [data-kind="jpg"]');
    await page.waitForTimeout(80);
    await page.click('lut-transfer-gallery [data-role="selAll"]');
    await page.waitForTimeout(80);
    s = await galleryState(page);
    check('全选只选中当前 JPG 筛选结果（3 张，不包含仅 ARW 的 DSC09834）',
      s.selected.length === 3 && s.selected.includes('DSC09836') && s.selected.includes('DSC09837') && s.selected.includes('DSC09835')
      && !s.selected.includes('DSC09834') && s.selAllText === '取消全选',
      `${s.selected.join(',')} · ${s.selAllText}`);
    await page.click('lut-transfer-gallery [data-role="selAll"]');
    await page.waitForTimeout(80);
    s = await galleryState(page);
    check('再次点击取消全选', s.selected.length === 0 && s.selAllText === '全选', `${s.selected.length} · ${s.selAllText}`);

    await page.screenshot({ path: path.join(TEST_DIR, 'ui_v035_gallery_filter.png'), fullPage: true });
    check('A 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // ============ B. 日期筛选稳定性：渐进读取中先选日期，后续条目到达不打断、不重置 ============
  {
    const context = await browser.newContext({ viewport: { width: 420, height: 900 }, locale: 'zh-CN' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.addInitScript(() => { window.__MOCK_PROGRESSIVE__ = true; });
    await page.addInitScript({ path: MOCK_INIT });
    await page.goto('http://127.0.0.1:8775/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
    await page.waitForTimeout(120);
    await page.click('[data-page="transfer"] [data-open="transfer-connect"]');
    await page.waitForSelector('lut-transfer-connect [data-role="connect"]', { state: 'visible' });
    await page.click('lut-transfer-connect [data-role="connect"]');

    // 第一批只有 2026-12-21 的 DSC09836，此时还在读取旧日期
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return g && g.querySelectorAll('.lut-photo-card').length === 1
        && g.querySelector('[data-role="reading"]') && !g.querySelector('[data-role="reading"]').hidden;
    }, { timeout: 5000 });
    const before = await galleryState(page);
    check('渐进读取中：首批照片出现时已直接列出全部 3 个日期与张数（未读日期直接显示张数）',
      before.names.join(',') === 'DSC09836.JPG' && before.dates.length === 4
      && before.dates.join(' | ') === '全部日期（3 张） | 2026-12-21（1 张） | 2026-12-20（1 张） | 2026-12-19（1 张）',
      `${before.names.join(',')} · ${before.dates.join(' | ')}`);

    // 聚焦下拉并选择 2026-12-21（模拟真机打开原生下拉），记录该 option 节点引用
    await page.focus('lut-transfer-gallery [data-role="dateMenu"]');
    await page.selectOption('lut-transfer-gallery [data-role="dateMenu"]', '2026-12-21');
    await page.evaluate(() => {
      window.__dateOptRef = document.querySelector('lut-transfer-gallery [data-role="dateMenu"] option[value="2026-12-21"]');
    });
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return g && g.querySelector('[data-role="reading"]')?.hidden === true;
    }, { timeout: 6000 });
    await page.waitForTimeout(450);
    // 等仍在途的两个旧日期请求返回并被丢弃（mock 延迟 650/950ms）
    await page.waitForFunction(() => {
      const logs = (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail || ''}`);
      return logs.some((x) => /^dlna:date\.abort:date=2026-12-20 /.test(x))
        && logs.some((x) => /^dlna:date\.abort:date=2026-12-19 /.test(x));
    }, { timeout: 2500 });
    const after = await selectAllDatesAndNodes(page);
    check('读取期间选择的日期在后续条目到达后仍保持选中（不被重置为全部）',
      after.dateValue === '2026-12-21' && after.names.join(',') === 'DSC09836.JPG',
      JSON.stringify({ dateValue: after.dateValue, names: after.names }));
    const stopped = await page.evaluate(() => {
      const g = document.querySelector('lut-transfer-gallery');
      const logs = (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail || ''}`);
      return {
        countText: g.querySelector('[data-role="count"]')?.textContent.trim() || '',
        connectOk: logs.find((x) => /^dlna:connect\.ok:/.test(x)) || '',
        aborts: logs.filter((x) => /^dlna:date\.abort:/.test(x)),
        done: logs.filter((x) => /^dlna:date\.done:/.test(x)),
      };
    });
    check('读取期间选定日期后停止其它日期：只保留所选日期照片，旧日期请求返回后丢弃且不再翻页',
      /共 1 张/.test(stopped.countText)
      && /photos=1 /.test(stopped.connectOk) && /datesDone=1\/3/.test(stopped.connectOk)
      && stopped.aborts.some((x) => /date=2026-12-20 /.test(x))
      && stopped.aborts.some((x) => /date=2026-12-19 /.test(x))
      && !stopped.done.some((x) => /date=2026-12-20 |date=2026-12-19 /.test(x)),
      JSON.stringify(stopped));
    check('下拉选项节点未被整块重建（保持原生选择不被打断）', after.sameRef === true, `sameRef=${after.sameRef}`);
    check('日期菜单直接显示全部日期与张数，当前筛选仍生效',
      after.dates.join(' | ') === '全部日期（3 张） | 2026-12-21（1 张） | 2026-12-20（1 张） | 2026-12-19（1 张）'
      && after.names.join(',') === 'DSC09836.JPG',
      `${after.dates.join(' | ')} · ${after.names.join(',')}`);

    const dateLog = await page.evaluate(() => (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail || ''}`));
    check('组件日志记录日期筛选结果', dateLog.some((x) => /transfer-gallery:date:2026-12-21/.test(x)), dateLog.filter((x) => /^transfer-gallery:date:/.test(x)).join(' ; '));

    // 失焦后再切日期：未读日期点选后按需只读该日期
    await page.click('lut-transfer-gallery [data-role="search"]');
    await page.waitForTimeout(80);
    await page.selectOption('lut-transfer-gallery [data-role="dateMenu"]', '2026-12-19');
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      const names = [...g.querySelectorAll('.lut-photo-name')].map((e) => e.textContent.trim());
      return names.join(',') === 'DSC09835.JPG' && g.querySelector('[data-role="reading"]')?.hidden === true;
    }, { timeout: 4000 });
    let s = await galleryState(page);
    check('读取完成后切换未读日期 2026-12-19，按需只读该日期并显示 DSC09835.JPG',
      s.dateValue === '2026-12-19' && s.names.join(',') === 'DSC09835.JPG',
      `${s.dateValue} · ${s.names.join(',')}`);
    await page.click('lut-transfer-gallery [data-role="kindSeg"] [data-kind="raw"]');
    await page.waitForTimeout(100);
    s = await galleryState(page);
    check('日期筛选与 RAW 格式筛选可叠加并保持日期（卡片切为 .ARW）',
      s.dateValue === '2026-12-19' && s.kindOn === 'raw' && s.names.join(',') === 'DSC09835.ARW',
      `${s.dateValue} · ${s.kindOn} · ${s.names.join(',')}`);
    await page.selectOption('lut-transfer-gallery [data-role="dateMenu"]', 'all');
    await page.click('lut-transfer-gallery [data-role="kindSeg"] [data-kind="all"]');
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      const names = [...g.querySelectorAll('.lut-photo-name')].map((e) => e.textContent.trim());
      return names.length === 3 && g.querySelector('[data-role="reading"]')?.hidden === true;
    }, { timeout: 4000 });
    s = await galleryState(page);
    check('切回全部日期后按需补齐剩余未读日期，恢复 3 张', s.names.join(',') === 'DSC09836.JPG,DSC09837.JPG,DSC09835.JPG', s.names.join(','));

    check('B 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); try { server.close(); } catch (_) {} process.exit(1); });