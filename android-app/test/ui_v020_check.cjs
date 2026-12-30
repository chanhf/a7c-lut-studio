// v0.2.0 UI 回归：两页四宫格 / 右上角设置 / 2K 预览 / 传输到相机 / DLNA 相册与批量下载 / 相机 LUT 删除确认
// 运行：node test/ui_v020_check.cjs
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

async function launchPage(browser, viewport) {
  const context = await browser.newContext({ viewport, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript({ path: MOCK_INIT });
  return { context, page, errors };
}

(async () => {
  await new Promise((r) => server.listen(8770, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: EDGE, headless: true,
    args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
  });

  // ================= 桌面端 =================
  const { context, page, errors } = await launchPage(browser, { width: 1280, height: 1000 });
  await page.goto('http://127.0.0.1:8770/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.waitForTimeout(150);

  // 1. 初始壳与传图四宫格
  let info = await page.evaluate(() => ({
    activeTab: document.querySelector('.lut-tab.on')?.textContent.trim(),
    visiblePage: [...document.querySelectorAll('.lut-main > .lut-page')].filter((p) => !p.hidden).map((p) => p.dataset.page),
    tiles: [...document.querySelectorAll('[data-page="transfer"] .lut-tile-title')].map((e) => e.textContent.trim()),
    gear: !!document.getElementById('btn-settings'),
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  }));
  check('初始默认在「传图」页', info.activeTab === '传图' && info.visiblePage.join() === 'transfer', JSON.stringify(info));
  check('传图页四宫格入口文案', info.tiles.join('|') === '连接相机|相机相册|下载任务|已下载', info.tiles.join('|'));
  check('右上角设置键存在', info.gear);
  check('桌面端无横向溢出', info.overflow <= 1, `overflow=${info.overflow}`);
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v020_transfer_grid.png'), fullPage: true });

  // 1.5 DLNA XML 解析单元（浏览器 DOMParser）
  const xmlInfo = await page.evaluate(async () => {
    const mod = await import('./js/core/dlna.js');
    const t = mod.__test__;
    const didl = `<?xml version="1.0" encoding="utf-8"?><DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/"><container id="2026-12-20" parentID="0" childCount="2"><dc:title>2026-12-20</dc:title></container><item id="1" parentID="2026-12-20"><dc:title>DSC09837.JPG</dc:title><dc:date>2026-12-20T10:11:12</dc:date><res protocolInfo="http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN" resolution="160x106" size="5000">http://192.168.122.1:64321/TN_DSC09837.JPG?!1!x</res></item><item id="2"><dc:title>DSC09837.ARW</dc:title><dc:date>2026-12-20T10:11:12</dc:date><res protocolInfo="http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN" resolution="160x106" size="4800">http://192.168.122.1:64321/TN_DSC09837.ARW?!2!x</res></item></DIDL-Lite>`;
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const soap = `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:BrowseResponse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1"><Result>${esc(didl)}</Result><NumberReturned>2</NumberReturned><TotalMatches>5</TotalMatches></u:BrowseResponse></s:Body></s:Envelope>`;
    const env = t.parseSoapEnvelope(soap);
    const parsed = t.parseDidl(env.resultXml);
    const direct = t.parseDidl(didl);
    // 纯片段（无根）解析
    const frag = t.parseDidl('<item id="9"><title>X.JPG</title><date>2026-01-01</date><res>http://x/TN_X.JPG?!9!x</res></item>');
    return {
      nr: env.numberReturned, tm: env.totalMatches,
      containers: parsed.containers.length, cTitle: parsed.containers[0] && parsed.containers[0].title,
      items: parsed.items.length, firstTitle: parsed.items[0] && parsed.items[0].title,
      firstRes: parsed.items[0] && parsed.items[0].res[0],
      directItems: direct.items.length, directContainers: direct.containers.length,
      fragItems: frag.items.length,
    };
  });
  check('DIDL-Lite / SOAP Result 解析正确', xmlInfo.nr === 2 && xmlInfo.tm === 5 && xmlInfo.containers === 1 && xmlInfo.cTitle === '2026-12-20' && xmlInfo.items === 2 && xmlInfo.firstTitle === 'DSC09837.JPG' && xmlInfo.firstRes.resolution === '160x106' && xmlInfo.firstRes.size === 5000 && xmlInfo.directItems === 2 && xmlInfo.directContainers === 1 && xmlInfo.fragItems === 1, JSON.stringify(xmlInfo));

  // 2. LUT 管理页四宫格 + 2K 预览
  await page.click('.lut-tab[data-tab="lut"]');
  await page.waitForTimeout(120);
  info = await page.evaluate(() => ({
    activeTab: document.querySelector('.lut-tab.on')?.textContent.trim(),
    tiles: [...document.querySelectorAll('[data-page="lut"] .lut-tile-title')].map((e) => e.textContent.trim()),
  }));
  check('切换到「LUT 管理」页', info.activeTab === 'LUT 管理');
  check('LUT 页四宫格入口文案', info.tiles.join('|') === '滤镜预览|本地滤镜包|在线滤镜库|相机 LUT', info.tiles.join('|'));

  await page.click('[data-page="lut"] [data-open="preview"]');
  await page.waitForFunction(() => {
    const p = document.querySelector('lut-preview');
    return p && p._hasDrawn && p._mode === 'linear_gl' && p.querySelector('[data-role="source"]')?.textContent.includes('2560×1440');
  }, { timeout: 60000 });
  info = await page.evaluate(() => {
    const p = document.querySelector('lut-preview');
    return {
      sub: document.querySelector('[data-page="lut"] [data-subtitle]')?.textContent.trim(),
      gridHidden: document.querySelector('[data-page="lut"] [data-grid="lut"]')?.hidden,
      source: p.querySelector('[data-role="source"]').textContent,
      meta: p.querySelector('[data-role="meta"]').textContent,
      mode: p._mode,
      packs: [...p.querySelectorAll('[data-role="pack"] option')].map((o) => ({ v: o.value, t: o.textContent })),
    };
  });
  check('打开滤镜预览二级页', info.sub === '滤镜预览' && info.gridHidden === true, info.sub);
  check('2K camera-linear WebGL 生效', info.mode === 'linear_gl' && info.source.includes('2560×1440'), `${info.mode} · ${info.source}`);
  check('内置滤镜包可用', info.packs.length >= 1, `${info.packs.length} 个：${info.packs.map((p) => p.t).join(', ')}`);
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v020_preview.png'), fullPage: true });

  // 3. 预览旁「传输到相机」+ 409 覆盖确认
  await page.evaluate(() => {
    const p = document.querySelector('lut-preview');
    const sel = p.querySelector('[data-role="pack"]');
    if (sel.options.length && sel.selectedIndex < 0) { sel.selectedIndex = 0; sel.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  await page.click('lut-preview [data-role="sendToCamera"]');
  await page.waitForSelector('lut-preview [data-role="sendConfirm"]:not([hidden])', { timeout: 5000 });
  info = await page.evaluate(() => ({
    text: document.querySelector('lut-preview [data-role="sendConfirmText"]').textContent,
    yes: document.querySelector('lut-preview [data-role="sendConfirmYes"]').textContent,
  }));
  check('传输到相机遇到同名包弹覆盖确认', info.text.includes('同名包') && info.yes.includes('覆盖'), info.text);
  await page.click('lut-preview [data-role="sendConfirmYes"]');
  await page.waitForFunction(() => {
    const n = document.querySelector('lut-preview [data-role="sendNotice"]');
    return n && !n.hidden && /已覆盖|已传输|传输/.test(n.textContent) && !document.querySelector('lut-preview [data-role="sendToCamera"]').disabled;
  }, { timeout: 8000 });
  info = await page.evaluate(() => ({
    notice: document.querySelector('lut-preview [data-role="sendNotice"]').textContent,
    log: window.__mockLog.filter((x) => x.kind === 'http' && x.method === 'PUT').map((x) => x.url),
  }));
  check('确认后覆盖上传成功', /已覆盖|已传输|传输/.test(info.notice), info.notice);
  check('覆盖上传带 overwrite=1', info.log.length >= 2 && info.log.some((u) => u.includes('overwrite=1')), info.log.join(' , '));

  // 4. 传图：连接 DLNA 相机并读取相册
  await page.click('.lut-tab[data-tab="transfer"]');
  await page.waitForTimeout(100);
  await page.click('[data-page="transfer"] [data-open="transfer-connect"]');
  await page.waitForSelector('lut-transfer-connect');
  info = await page.evaluate(() => ({
    target: document.querySelector('lut-transfer-connect [data-role="target"]')?.textContent,
    sub: document.querySelector('[data-page="transfer"] [data-subtitle]')?.textContent.trim(),
  }));
  check('连接相机页显示 DLNA 目标', info.target === '192.168.122.1:64321' && info.sub === '连接相机', JSON.stringify(info));
  await page.click('lut-transfer-connect [data-role="connect"]');
  await page.waitForFunction(() => {
    const g = document.querySelector('lut-transfer-gallery');
    return g && !g.hidden && g.querySelectorAll('.lut-photo-card').length === 3;
  }, { timeout: 20000 });
  await page.waitForFunction(() => document.querySelectorAll('lut-transfer-gallery .lut-photo-thumb img.is-loaded').length === 3, { timeout: 8000 }).catch(() => {});

  info = await page.evaluate(() => {
    const g = document.querySelector('lut-transfer-gallery');
    const cards = [...g.querySelectorAll('.lut-photo-card')].map((c) => ({
      name: c.querySelector('.lut-photo-name')?.textContent,
      badges: [...c.querySelectorAll('.lut-tag')].map((t) => t.textContent.trim()),
      rawDisabled: c.querySelector('[data-dl="raw"]')?.disabled,
      jpgDisabled: c.querySelector('[data-dl="jpg"]')?.disabled,
      thumbLoaded: !!c.querySelector('img.is-loaded'),
    }));
    return {
      sub: document.querySelector('[data-page="transfer"] [data-subtitle]')?.textContent.trim(),
      cards,
      dates: [...g.querySelectorAll('[data-role="dateMenu"] option')].map((o) => o.textContent.trim()),
      dateValue: g.querySelector('[data-role="dateMenu"]')?.value,
      sortOn: g.querySelector('[data-role="sortSeg"] button.on')?.dataset.sort,
      bridge: {
        transferStart: window.__mockLog.some((x) => x.kind === 'soap' && x.action === 'X_TransferStart'),
        pushRoot: window.__mockLog.some((x) => x.kind === 'soap' && x.action === 'X_GetPushRoot'),
        bogusContentList: window.__mockLog.some((x) => x.kind === 'soap' && x.action === 'X_GetContentList'),
        browse: window.__mockLog.some((x) => x.kind === 'soap' && x.action === 'Browse'),
        thumbs: window.__mockLog.filter((x) => x.kind === 'http-result' && /:64321\/(TN|SM)_/.test(x.url)).length,
      },
    };
  });
  check('连接成功进入相机相册页', info.sub === '相机相册' && info.cards.length === 3, `${info.sub} · ${info.cards.length} 张`);
  check('默认最新日期在前', info.cards.map((c) => c.name).join(',') === 'DSC09836.JPG,DSC09837.JPG,DSC09835.JPG', info.cards.map((c) => c.name).join(','));
  check('JPG/RAW 徽标识别正确（未单列 RAW 的照片也可按 ORG 通道尝试）', info.cards.every((c) => c.badges.join('+') === 'JPG+RAW'), info.cards.map((c) => c.badges.join('+')).join(' | '));
  check('所有照片卡片 RAW/JPG 按钮都可用', info.cards.every((c) => c.rawDisabled === false && c.jpgDisabled === false), JSON.stringify(info.cards.map((c) => [c.name, c.jpgDisabled, c.rawDisabled])));
  check('缩略图懒加载完成', info.cards.every((c) => c.thumbLoaded), `loaded=${info.cards.filter((c) => c.thumbLoaded).length}/3 · 缩略图请求=${info.bridge.thumbs}`);
  check('日期二级菜单按日期倒序并带数量', info.dates.join(' | ') === '全部日期（3 张） | 2026-12-21（1 张） | 2026-12-20（1 张） | 2026-12-19（1 张）' && info.dateValue === 'all', info.dates.join(' | '));
  check('排序默认选中倒序', info.sortOn === 'desc', String(info.sortOn));
  check('按机身原厂协议：X_TransferStart → X_GetPushRoot → ContentDirectory Browse', info.bridge.transferStart && info.bridge.pushRoot && info.bridge.browse && !info.bridge.bogusContentList && info.bridge.thumbs >= 3, `start=${info.bridge.transferStart} root=${info.bridge.pushRoot} browse=${info.bridge.browse} bogus=${info.bridge.bogusContentList} thumbs=${info.bridge.thumbs}`);
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v020_gallery.png'), fullPage: true });

  // 5. 选择 / 搜索 / 日期筛选
  await page.click('lut-transfer-gallery .lut-photo-card[data-id="DSC09836"] .lut-pick');
  await page.click('lut-transfer-gallery .lut-photo-card[data-id="DSC09837"] .lut-pick');
  info = await page.evaluate(() => ({
    selected: document.querySelectorAll('lut-transfer-gallery .lut-photo-card.sel').length,
    count: document.querySelector('lut-transfer-gallery [data-role="count"]').textContent,
    dlText: document.querySelector('lut-transfer-gallery [data-role="dlSel"]').textContent,
  }));
  check('点右上角勾选可多选', info.selected === 2 && info.count.includes('已选 2'), `${info.count} · ${info.dlText}`);
  check('批量按钮显示格式', info.dlText.includes('下载所选（RAW）'), info.dlText);

  await page.fill('lut-transfer-gallery [data-role="search"]', '09837');
  await page.waitForTimeout(350);
  info = await page.evaluate(() => ({
    cards: document.querySelectorAll('lut-transfer-gallery .lut-photo-card').length,
    name: document.querySelector('lut-transfer-gallery .lut-photo-name')?.textContent,
  }));
  check('搜索按文件名过滤', info.cards === 1 && info.name === 'DSC09837.JPG', `${info.cards} · ${info.name}`);
  await page.fill('lut-transfer-gallery [data-role="search"]', '');
  await page.waitForTimeout(350);
  await page.selectOption('lut-transfer-gallery [data-role="dateMenu"]', '2026-12-21');
  await page.waitForTimeout(120);
  info = await page.evaluate(() => ({
    cards: document.querySelectorAll('lut-transfer-gallery .lut-photo-card').length,
    name: document.querySelector('lut-transfer-gallery .lut-photo-name')?.textContent,
    sel: document.querySelectorAll('lut-transfer-gallery .lut-photo-card.sel').length,
    dateValue: document.querySelector('lut-transfer-gallery [data-role="dateMenu"]')?.value,
  }));
  check('日期二级菜单按日期过滤', info.cards === 1 && info.name === 'DSC09836.JPG' && info.dateValue === '2026-12-21', `${info.cards} · ${info.name} · ${info.dateValue}`);
  await page.selectOption('lut-transfer-gallery [data-role="dateMenu"]', 'all');
  await page.waitForTimeout(120);

  // 正序/倒序切换：日期、文件名同时翻转
  await page.click('lut-transfer-gallery [data-role="sortSeg"] [data-sort="asc"]');
  await page.waitForTimeout(120);
  info = await page.evaluate(() => ({
    names: [...document.querySelectorAll('lut-transfer-gallery .lut-photo-name')].map((e) => e.textContent.trim()),
    dates: [...document.querySelectorAll('lut-transfer-gallery [data-role="dateMenu"] option')].map((o) => o.textContent.trim()),
    sortOn: document.querySelector('lut-transfer-gallery [data-role="sortSeg"] button.on')?.dataset.sort,
  }));
  check('切换正序：最早日期在前且菜单同步正序', info.names.join(',') === 'DSC09835.JPG,DSC09837.JPG,DSC09836.JPG' && info.sortOn === 'asc' && info.dates[1].startsWith('2026-12-19'), `${info.names.join(',')} · ${info.sortOn} · ${info.dates.join(' | ')}`);
  await page.click('lut-transfer-gallery [data-role="sortSeg"] [data-sort="desc"]');
  await page.waitForTimeout(120);
  info = await page.evaluate(() => ({
    names: [...document.querySelectorAll('lut-transfer-gallery .lut-photo-name')].map((e) => e.textContent.trim()),
    sortOn: document.querySelector('lut-transfer-gallery [data-role="sortSeg"] button.on')?.dataset.sort,
  }));
  check('切回倒序：恢复最新日期在前', info.names.join(',') === 'DSC09836.JPG,DSC09837.JPG,DSC09835.JPG' && info.sortOn === 'desc', `${info.names.join(',')} · ${info.sortOn}`);

  // 6. 批量下载 RAW（DSC09837 有 RAW 成功；DSC09836 只有 JPG，ORG RAW 返回 404 → 失败并提示）
  await page.click('lut-transfer-gallery [data-role="dlSel"]');
  await page.waitForFunction(() => {
    const b = document.querySelector('lut-transfer-gallery [data-role="batch"]');
    return b && !b.hidden && b.textContent.includes('本轮下载完成');
  }, { timeout: 10000 });
  await page.waitForTimeout(120);
  info = await page.evaluate(() => ({
    batch: document.querySelector('lut-transfer-gallery [data-role="batch"]').textContent,
    downloadLog: window.__mockLog.filter((x) => x.kind === 'download').map((x) => x.fileName),
    records: JSON.parse(localStorage.getItem('a7clut.downloadRecords.v1') || '{"items":[]}').items,
  }));
  check('批量 RAW 逐张尝试：JPG-only 失败、有 RAW 的成功', info.downloadLog.length === 2 && info.downloadLog.includes('DSC09837.ARW') && info.downloadLog.includes('DSC09836.ARW'), info.downloadLog.join(', '));
  check('批量下载结果提示（成功 1 · 失败 1）', /成功 1/.test(info.batch) && /失败 1/.test(info.batch), info.batch);
  check('下载记录写入 localStorage', info.records.length === 1 && info.records[0].fileName === 'DSC09837.ARW' && info.records[0].path === '下载/A7CLUT/DSC09837.ARW', JSON.stringify(info.records[0] || {}));

  // 7. 下载任务页 & 已下载页
  await page.click('[data-page="transfer"] [data-back]');
  await page.waitForTimeout(150);
  await page.click('[data-page="transfer"] [data-open="transfer-queue"]');
  await page.waitForSelector('lut-transfer-queue');
  await page.waitForTimeout(100);
  info = await page.evaluate(() => {
    const q = document.querySelector('lut-transfer-queue');
    const rows = [...q.querySelectorAll('.lut-dl-row')].map((r) => ({ cls: r.className, text: r.textContent.replace(/\s+/g, ' ').trim() }));
    return {
      rows: rows.length,
      doneText: rows.filter((r) => /done/.test(r.cls)).map((r) => r.text).join(' | '),
      errText: rows.filter((r) => /error/.test(r.cls)).map((r) => r.text).join(' | '),
      summary: q.querySelector('[data-role="summary"]')?.textContent,
    };
  });
  check('下载任务页显示完成记录', info.rows === 2 && info.doneText.includes('DSC09837.ARW') && info.doneText.includes('下载/A7CLUT/DSC09837.ARW'), `${info.doneText} · rows=${info.rows}`);
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v020_queue.png'), fullPage: true });

  await page.click('[data-page="transfer"] [data-back]');
  await page.waitForTimeout(150);
  await page.click('[data-page="transfer"] [data-open="transfer-files"]');
  await page.waitForSelector('lut-transfer-files');
  await page.waitForTimeout(100);
  info = await page.evaluate(() => {
    const f = document.querySelector('lut-transfer-files');
    const row = f.querySelector('.lut-file-row');
    return {
      rows: f.querySelectorAll('.lut-file-row').length,
      text: row?.textContent.replace(/\s+/g, ' ').trim(),
      iconClass: row?.querySelector('.lut-file-icon')?.className,
    };
  });
  check('已下载页显示持久化记录', info.rows === 1 && info.text.includes('DSC09837.ARW') && info.text.includes('下载/A7CLUT/DSC09837.ARW') && /raw/.test(info.iconClass || ''), info.text);

  // 8. 单张下载 JPG
  await page.click('[data-page="transfer"] [data-back]');
  await page.waitForTimeout(150);
  await page.click('[data-page="transfer"] [data-open="transfer-gallery"]');
  await page.waitForSelector('lut-transfer-gallery:not([hidden])');
  await page.waitForTimeout(150);
  await page.click('lut-transfer-gallery .lut-photo-card[data-id="DSC09836"] [data-dl="jpg"]');
  await page.waitForFunction(() => {
    const c = document.querySelector('lut-transfer-gallery .lut-photo-card[data-id="DSC09836"]');
    return c && c.querySelector('[data-prog]')?.classList.contains('is-done') && !c.querySelector('[data-dl="jpg"]').disabled;
  }, { timeout: 8000 });
  info = await page.evaluate(() => ({
    log: window.__mockLog.filter((x) => x.kind === 'download').map((x) => x.fileName),
    records: JSON.parse(localStorage.getItem('a7clut.downloadRecords.v1') || '{"items":[]}').items.map((r) => r.fileName),
  }));
  check('单张下载 JPG 成功并记录', info.log.includes('DSC09836.JPG') && info.records.includes('DSC09836.JPG'), info.log.join(', '));

  // 9. 设置页
  await page.click('#btn-settings');
  await page.waitForSelector('lut-settings');
  await page.waitForTimeout(120);
  info = await page.evaluate(() => {
    const s = document.querySelector('lut-settings');
    return {
      settingsVisible: !document.querySelector('[data-page="settings"]').hidden,
      url: s.querySelector('[data-role="url"]').value,
      camIp: s.querySelector('[data-role="camIp"]').value,
      camPort: s.querySelector('[data-role="camPort"]').value,
      dlIp: s.querySelector('[data-role="dlIp"]').value,
      dlPort: s.querySelector('[data-role="dlPort"]').value,
      debug: !!document.querySelector('lut-debug-log'),
      tabsActive: document.querySelectorAll('.lut-tab.on').length,
      topDisplay: getComputedStyle(document.querySelector('.lut-top')).display,
      tabsDisplay: getComputedStyle(document.querySelector('.lut-tabs')).display,
      cardTitles: [...s.querySelectorAll('.lut-card-title')].map((e) => e.textContent.trim()),
      hasUiImport: !!s.querySelector('[data-role="uiImport"]'),
    };
  });
  check('右上角设置页打开', info.settingsVisible && info.tabsActive === 0);
  check('设置页隐藏全局顶栏与 tab 栏', info.topDisplay === 'none' && info.tabsDisplay === 'none', `top=${info.topDisplay} tabs=${info.tabsDisplay}`);
  check('设置页已移除「界面修改包」卡片与入口', !info.cardTitles.includes('界面修改包（免安卓环境）') && !info.hasUiImport, info.cardTitles.join('|'));
  check('设置页包含滤镜库地址', info.url.includes('cdn.jsdelivr.net/gh/chanhf/zvlook-curves@main/packs/'), info.url);
  check('设置页包含 7790 与 DLNA 64321 地址', info.camIp === '192.168.122.1' && info.camPort === '7790' && info.dlIp === '192.168.122.1' && info.dlPort === '64321', JSON.stringify(info));
  check('设置页挂载调试日志组件', info.debug);
  await page.click('lut-settings [data-role="camTest"]');
  await page.waitForFunction(() => {
    const n = document.querySelector('lut-settings [data-role="camNotice"]');
    return n && !n.hidden && /可连接相机 LUT 服务/.test(n.textContent);
  }, { timeout: 6000 });
  await page.click('lut-settings [data-role="dlTest"]');
  await page.waitForFunction(() => {
    const n = document.querySelector('lut-settings [data-role="dlNotice"]');
    return n && !n.hidden && /可连接/.test(n.textContent);
  }, { timeout: 6000 });
  info = await page.evaluate(() => ({
    camNotice: document.querySelector('lut-settings [data-role="camNotice"]').textContent,
    dlNotice: document.querySelector('lut-settings [data-role="dlNotice"]').textContent,
    debugCount: document.querySelector('lut-debug-log [data-role="count"]')?.textContent,
  }));
  check('设置页可测试相机 7790 连接', /可连接相机 LUT 服务/.test(info.camNotice), info.camNotice);
  check('设置页可测试 DLNA 连接', /可连接/.test(info.dlNotice), info.dlNotice);
  check('组件调用日志有记录', /\d+ 条/.test(info.debugCount || '') && parseInt(info.debugCount, 10) > 10, info.debugCount);
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v020_settings.png'), fullPage: true });

  await page.click('[data-page="settings"] [data-back]');
  await page.waitForTimeout(180);
  info = await page.evaluate(() => ({
    page: [...document.querySelectorAll('.lut-main > .lut-page')].filter((p) => !p.hidden).map((p) => p.dataset.page),
    sub: document.querySelector('[data-page="transfer"] [data-subtitle]')?.textContent.trim(),
    galleryVisible: !document.querySelector('lut-transfer-gallery')?.hidden,
  }));
  check('设置页返回回到进入前的页面（相机相册）', info.page.join() === 'transfer' && info.galleryVisible === true && info.sub === '相机相册', JSON.stringify(info));

  // 10. 相机 LUT 页面：连接 / 详情 / 删除确认 / 取消 / 确认删除
  await page.click('.lut-tab[data-tab="lut"]');
  await page.waitForTimeout(100);
  await page.click('[data-page="lut"] [data-open="camera"]');
  await page.waitForSelector('lut-camera');
  info = await page.evaluate(() => ({
    target: document.querySelector('lut-camera [data-role="target"]')?.textContent,
    sub: document.querySelector('[data-page="lut"] [data-subtitle]')?.textContent.trim(),
  }));
  check('相机 LUT 页显示设置中的地址', info.target.includes('192.168.122.1:7790') && info.target.includes('免口令') && info.sub === '相机 LUT', JSON.stringify(info));
  await page.click('lut-camera [data-role="connect"]');
  await page.waitForFunction(() => {
    const c = document.querySelector('lut-camera');
    return c && c.querySelector('[data-role="status"]').textContent.includes('已连接') && c.querySelectorAll('.lut-cam-row').length === 2;
  }, { timeout: 8000 });
  info = await page.evaluate(() => ({
    status: document.querySelector('lut-camera [data-role="status"]').textContent,
    rows: [...document.querySelectorAll('lut-camera .lut-cam-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
  }));
  check('连接相机并读取到 2 个包', info.rows.length === 2 && info.rows[0].includes('demo') && info.rows[1].includes('film'), info.status);
  // 详情：在包行下方直接展开，仅保留滤镜名与排序箭头
  await page.click('lut-camera .lut-cam-row [data-action="detail"]');
  await page.waitForFunction(() => {
    const item = document.querySelector('lut-camera .lut-cam-item.open');
    return item && item.querySelectorAll('.lut-cam-look-row').length === 2;
  }, { timeout: 6000 });
  check('相机包详情在原行内展开并显示两条 Look 与上下移箭头', await page.evaluate(() => {
    const item = document.querySelector('lut-camera .lut-cam-item.open');
    return !!item
      && item.querySelectorAll('.lut-cam-look-row').length === 2
      && item.querySelectorAll('[data-action="lookUp"]').length === 2
      && item.querySelectorAll('[data-action="lookDown"]').length === 2
      && !document.querySelector('lut-camera .lut-table, lut-camera [data-role="detail"]');
  }));
  // 列表删除：取消
  await page.click('lut-camera .lut-cam-row [data-action="delete"]');
  await page.waitForSelector('lut-camera [data-role="confirm"]:not([hidden])');
  info = await page.evaluate(() => ({
    text: document.querySelector('lut-camera [data-role="confirmText"]').textContent,
    yes: document.querySelector('lut-camera [data-role="confirmYes"]').textContent,
  }));
  check('删除弹出确认提示', info.text.includes('再次确认从相机 SD 卡删除整包「demo.bin」吗') && info.yes.includes('确认删除'), info.text);
  await page.click('lut-camera [data-role="confirmNo"]');
  await page.waitForTimeout(80);
  info = await page.evaluate(() => ({
    hidden: document.querySelector('lut-camera [data-role="confirm"]').hidden,
    rows: document.querySelectorAll('lut-camera .lut-cam-row').length,
  }));
  check('取消删除不改变列表', info.hidden === true && info.rows === 2);
  // 列表删除：确认
  await page.click('lut-camera .lut-cam-row [data-action="delete"]');
  await page.waitForSelector('lut-camera [data-role="confirm"]:not([hidden])');
  await page.click('lut-camera [data-role="confirmYes"]');
  await page.waitForFunction(() => {
    const c = document.querySelector('lut-camera');
    return c && c.querySelector('[data-role="notice"]').textContent.includes('已删除 demo') && c.querySelectorAll('.lut-cam-row').length === 1;
  }, { timeout: 8000 });
  info = await page.evaluate(() => ({
    notice: document.querySelector('lut-camera [data-role="notice"]').textContent,
    rows: [...document.querySelectorAll('lut-camera .lut-cam-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
  }));
  check('确认删除相机包并提示回落', info.notice.includes('回落到 film') && info.rows.length === 1 && info.rows[0].includes('film'), info.notice);
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v020_camera.png'), fullPage: true });

  // 11. 页面无报错
  check('桌面端无 pageerror / console.error', errors.length === 0, errors.slice(0, 4).join(' || '));
  await context.close();

  // ================= 移动端（390×844） =================
  const mob = await launchPage(browser, { width: 390, height: 844 });
  await mob.page.goto('http://127.0.0.1:8770/index.html', { waitUntil: 'load' });
  await mob.page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await mob.page.waitForTimeout(150);
  info = await mob.page.evaluate(() => {
    const tiles = [...document.querySelectorAll('[data-page="transfer"] .lut-tile')].map((t) => {
      const r = t.getBoundingClientRect();
      return { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width) };
    });
    return {
      tiles,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      activeTab: document.querySelector('.lut-tab.on')?.textContent.trim(),
    };
  });
  check('移动端传图四宫格 2×2', info.tiles.length === 4 && info.tiles[0].top === info.tiles[1].top && info.tiles[2].top > info.tiles[0].top + 40 && info.tiles[0].left !== info.tiles[1].left, JSON.stringify(info.tiles));
  check('移动端无横向溢出', info.overflow <= 1, `overflow=${info.overflow}`);
  await mob.page.screenshot({ path: path.join(TEST_DIR, 'ui_v020_mobile_grid.png'), fullPage: true });

  // 移动端进入相册，验证 2 列与无溢出
  await mob.page.click('[data-page="transfer"] [data-open="transfer-connect"]');
  await mob.page.waitForSelector('lut-transfer-connect');
  await mob.page.click('lut-transfer-connect [data-role="connect"]');
  await mob.page.waitForFunction(() => {
    const g = document.querySelector('lut-transfer-gallery');
    return g && !g.hidden && g.querySelectorAll('.lut-photo-card').length === 3;
  }, { timeout: 20000 });
  await mob.page.waitForTimeout(400);
  info = await mob.page.evaluate(() => {
    const cards = [...document.querySelectorAll('lut-transfer-gallery .lut-photo-card')].map((c) => {
      const r = c.getBoundingClientRect();
      return { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width) };
    });
    return { cards, overflow: document.documentElement.scrollWidth - window.innerWidth };
  });
  check('移动端相册缩略图 2 列', info.cards.length === 3 && info.cards[0].top === info.cards[1].top && info.cards[2].top > info.cards[0].top + 40, JSON.stringify(info.cards));
  check('移动端相册无横向溢出', info.overflow <= 1, `overflow=${info.overflow}`);
  await mob.page.screenshot({ path: path.join(TEST_DIR, 'ui_v020_mobile_gallery.png'), fullPage: true });

  // 移动端设置页无溢出
  await mob.page.click('.lut-tab[data-tab="lut"]');
  await mob.page.waitForTimeout(100);
  await mob.page.click('#btn-settings');
  await mob.page.waitForSelector('lut-settings');
  await mob.page.waitForTimeout(120);
  info = await mob.page.evaluate(() => ({ overflow: document.documentElement.scrollWidth - window.innerWidth }));
  check('移动端设置页无横向溢出', info.overflow <= 1, `overflow=${info.overflow}`);
  await mob.page.screenshot({ path: path.join(TEST_DIR, 'ui_v020_mobile_settings.png'), fullPage: true });
  check('移动端无 pageerror / console.error', mob.errors.length === 0, mob.errors.slice(0, 4).join(' || '));
  await mob.context.close();

  await browser.close();
  server.close();

  const failed = results.filter((r) => !r.ok);
  console.log(`\n==== ${results.length - failed.length}/${results.length} passed ====`);
  if (failed.length) {
    console.log('FAILED:');
    for (const f of failed) console.log(' -', f.name, f.detail ? `(${f.detail})` : '');
    process.exit(1);
  }
})().catch((e) => {
  console.error('TEST CRASH:', e);
  try { server.close(); } catch (_) {}
  process.exit(2);
});