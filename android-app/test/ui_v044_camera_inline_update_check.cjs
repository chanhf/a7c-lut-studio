// v0.3.18 回归：相机 LUT 包详情在原行下方展开（仅滤镜名 + 排序箭头）；设置页版本号与检查更新（GitHub Release）
// 运行：node test/ui_v044_camera_inline_update_check.cjs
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

(async () => {
  await new Promise((r) => server.listen(8783, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript({ path: MOCK_INIT });
  await page.goto('http://127.0.0.1:8783/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.waitForTimeout(120);

  // 1) 版本比较与 APK 地址选择（纯函数）
  const unit = await page.evaluate(async () => {
    const u = await import('/js/core/update.js');
    return {
      newer: u.compareVersions('v0.3.21', '0.3.20'),
      same: u.compareVersions('0.3.20', 'v0.3.20'),
      older: u.compareVersions('0.3.18', '0.3.20'),
      minorNewer: u.compareVersions('0.4.0', '0.3.20'),
      assetPicked: u.selectApkUrl({ version: '0.3.21', assets: [{ name: 'notes.txt', browser_download_url: 'https://x/notes.txt' }, { name: 'A7C-LUT-Studio-v0.3.21.apk', browser_download_url: 'https://x/a.apk' }] }),
      fallbackUrl: u.selectApkUrl({ version: '0.3.22', assets: [] }),
    };
  });
  check('版本比较：高于/等于/低于/跨次版本均正确',
    unit.newer === 1 && unit.same === 0 && unit.older === -1 && unit.minorNewer === 1, JSON.stringify(unit));
  check('Release 有 APK 资产优先取资产地址，无资产按约定文件名拼接下载地址',
    unit.assetPicked === 'https://x/a.apk'
      && unit.fallbackUrl === 'https://github.com/chanhf/a7c-lut-studio/releases/download/v0.3.22/A7C-LUT-Studio-v0.3.22.apk',
    JSON.stringify({ assetPicked: unit.assetPicked, fallbackUrl: unit.fallbackUrl }));

  // 2) 设置页：版本号 + 检查更新按钮
  await page.click('#btn-settings');
  await page.waitForSelector('lut-settings');
  await page.waitForTimeout(100);
  const settingsUi = await page.evaluate(() => {
    const s = document.querySelector('lut-settings');
    const about = s.querySelector('.lut-about');
    return {
      text: about ? about.textContent.replace(/\s+/g, ' ').trim() : '',
      version: s.querySelector('[data-role="versionBadge"]')?.textContent.trim() || '',
      button: s.querySelector('[data-role="checkUpdate"]')?.textContent.trim() || '',
      visible: !!(about && s.querySelector('[data-role="checkUpdate"]')),
    };
  });
  check('设置页显示当前版本号 v0.3.20 与「检查更新」按钮',
    settingsUi.visible && settingsUi.version === '当前版本 v0.3.20' && settingsUi.button === '检查更新'
      && settingsUi.text.includes('索创 v0.3.20') && settingsUi.text.includes('作者：Evan'),
    JSON.stringify(settingsUi));

  // 3) GitHub 有更新版本：自动用系统浏览器打开 APK 下载地址
  await page.evaluate(() => {
    window.__mockState.externalUrls.length = 0;
    window.__mockState.githubRelease = {
      tag_name: 'v0.3.21',
      html_url: 'https://github.com/chanhf/a7c-lut-studio/releases/tag/v0.3.21',
      assets: [{ name: 'A7C-LUT-Studio-v0.3.21.apk', browser_download_url: 'https://github.com/chanhf/a7c-lut-studio/releases/download/v0.3.21/A7C-LUT-Studio-v0.3.21.apk' }],
    };
  });
  await page.click('lut-settings [data-role="checkUpdate"]');
  await page.waitForFunction(() => {
    const n = document.querySelector('lut-settings [data-role="updateNotice"]');
    return n && !n.hidden && /发现新版本 v0\.3\.21/.test(n.textContent);
  }, { timeout: 6000 });
  const updNew = await page.evaluate(() => ({
    notice: document.querySelector('lut-settings [data-role="updateNotice"]').textContent,
    opened: window.__mockState.externalUrls.slice(),
    btn: document.querySelector('lut-settings [data-role="checkUpdate"]').textContent.trim(),
    reqs: window.__mockState.log.filter((x) => x.kind === 'http' && /api\.github\.com/.test(x.url)).map((x) => x.url),
  }));
  check('GitHub 版本更新时自动打开浏览器到 GitHub APK 资产地址',
    updNew.opened.length === 1
      && updNew.opened[0] === 'https://github.com/chanhf/a7c-lut-studio/releases/download/v0.3.21/A7C-LUT-Studio-v0.3.21.apk'
      && /发现新版本 v0\.3\.21/.test(updNew.notice) && updNew.btn === '检查更新'
      && updNew.reqs.length >= 1,
    JSON.stringify(updNew));

  // 4) GitHub 版本相同：提示已是最新，不再打开浏览器
  await page.evaluate(() => {
    window.__mockState.githubRelease = {
      tag_name: 'v0.3.20',
      html_url: 'https://github.com/chanhf/a7c-lut-studio/releases/tag/v0.3.20',
      assets: [{ name: 'A7C-LUT-Studio-v0.3.20.apk', browser_download_url: 'https://github.com/chanhf/a7c-lut-studio/releases/download/v0.3.20/A7C-LUT-Studio-v0.3.20.apk' }],
    };
  });
  await page.click('lut-settings [data-role="checkUpdate"]');
  await page.waitForFunction(() => {
    const n = document.querySelector('lut-settings [data-role="updateNotice"]');
    return n && !n.hidden && /已是最新版本 v0\.3\.20/.test(n.textContent);
  }, { timeout: 6000 });
  const updSame = await page.evaluate(() => ({
    notice: document.querySelector('lut-settings [data-role="updateNotice"]').textContent,
    openedCount: window.__mockState.externalUrls.length,
  }));
  check('GitHub 版本不高于本机时提示已是最新且不打开浏览器',
    updSame.openedCount === 1 && /已是最新版本 v0\.3\.20/.test(updSame.notice), JSON.stringify(updSame));

  // 5) GitHub 接口失败：给出失败提示且不打开浏览器
  await page.evaluate(() => { window.__mockState.githubRelease = { __error: 403 }; });
  await page.click('lut-settings [data-role="checkUpdate"]');
  await page.waitForFunction(() => {
    const n = document.querySelector('lut-settings [data-role="updateNotice"]');
    return n && !n.hidden && /检查更新失败/.test(n.textContent);
  }, { timeout: 6000 });
  const updErr = await page.evaluate(() => ({
    notice: document.querySelector('lut-settings [data-role="updateNotice"]').textContent,
    openedCount: window.__mockState.externalUrls.length,
    btn: document.querySelector('lut-settings [data-role="checkUpdate"]').textContent.trim(),
  }));
  check('检查更新失败时保留失败提示且按钮恢复可用',
    updErr.openedCount === 1 && /检查更新失败/.test(updErr.notice) && updErr.btn === '检查更新', JSON.stringify(updErr));

  // 6) 相机 LUT 管理：详情按钮保持文案，点击在原包行下方展开，仅滤镜名与排序箭头
  await page.click('[data-page="settings"] [data-back]');
  await page.waitForTimeout(120);
  await page.click('.lut-tab[data-tab="lut"]');
  await page.click('[data-page="lut"] [data-open="camera"]');
  await page.waitForSelector('lut-camera');
  await page.click('lut-camera [data-role="connect"]');
  await page.waitForFunction(() => {
    const c = document.querySelector('lut-camera');
    return c && c.querySelector('[data-role="status"]').textContent.includes('已连接') && c.querySelectorAll('.lut-cam-row').length === 2;
  }, { timeout: 8000 });
  const before = await page.evaluate(() => ({
    detailTexts: [...document.querySelectorAll('lut-camera [data-action="detail"]')].map((b) => b.textContent.trim()),
    hasBottomDetail: !!document.querySelector('lut-camera [data-role="detail"]'),
  }));
  check('相机页保留「详情」按钮文案且不再有底部独立详情容器',
    before.detailTexts.every((t) => t === '详情') && !before.hasBottomDetail, JSON.stringify(before));

  await page.click('lut-camera .lut-cam-item:nth-child(2) [data-action="detail"]');
  await page.waitForFunction(() => {
    const item = document.querySelector('lut-camera .lut-cam-item.open');
    return item && item.querySelectorAll('.lut-cam-look-row').length === 2;
  }, { timeout: 6000 });
  const opened = await page.evaluate(() => {
    const items = [...document.querySelectorAll('lut-camera .lut-cam-item')];
    const openItems = items.filter((x) => x.classList.contains('open'));
    const item = openItems[0];
    const detail = item ? item.querySelector('.lut-cam-inline') : null;
    return {
      itemCount: items.length,
      openIndex: item ? items.indexOf(item) : -1,
      openCount: openItems.length,
      afterRow: !!(item && detail && item.querySelector('.lut-cam-row').nextElementSibling === detail),
      rowCount: detail ? detail.querySelectorAll('.lut-cam-look-row').length : 0,
      names: detail ? [...detail.querySelectorAll('.lut-cam-look-name')].map((x) => x.textContent.trim()) : [],
      upDownCount: detail ? detail.querySelectorAll('[data-action="lookUp"], [data-action="lookDown"]').length : 0,
      rowChildren: detail ? [...detail.querySelectorAll('.lut-cam-look-row:first-child > *')].map((x) => x.className) : [],
      detailText: detail ? detail.textContent.replace(/\s+/g, ' ').trim() : '',
      oldTable: !!document.querySelector('lut-camera .lut-table'),
      bottomDetail: !!document.querySelector('lut-camera [data-role="detail"]'),
      deleteButtons: document.querySelectorAll('lut-camera [data-action="delete"]').length,
      expandedAttr: document.querySelector('lut-camera .lut-cam-item.open [data-action="detail"]')?.getAttribute('aria-expanded') || '',
    };
  });
  check('点击第二个包的详情后，在原包行下方就地展开 Look 列表（仅一个包展开）',
    opened.itemCount === 2 && opened.openCount === 1 && opened.openIndex === 1 && opened.afterRow
      && opened.rowCount === 2 && opened.names.length === 2 && opened.upDownCount === 4 && opened.expandedAttr === 'true'
      && opened.deleteButtons === 2,
    JSON.stringify(opened));
  check('展开内容只保留滤镜名与 ↑/↓ 排序箭头，不含饱和/淡化/反差等参数列',
    opened.rowChildren.length === 2
      && opened.rowChildren[0].includes('lut-cam-look-name')
      && opened.rowChildren[1] === 'lut-cam-ops'
      && !opened.oldTable && !opened.bottomDetail
      && !/饱和|淡化|反差|高光|阴影|网格|短码/.test(opened.detailText),
    JSON.stringify({ rowChildren: opened.rowChildren, detailText: opened.detailText }));

  // 点同一个详情按钮收起
  await page.click('lut-camera .lut-cam-item.open [data-action="detail"]');
  await page.waitForFunction(() => !document.querySelector('lut-camera .lut-cam-item.open'), { timeout: 5000 });
  const closed = await page.evaluate(() => ({
    openCount: document.querySelectorAll('lut-camera .lut-cam-item.open').length,
    inlineCount: document.querySelectorAll('lut-camera .lut-cam-inline').length,
    detailTexts: [...document.querySelectorAll('lut-camera [data-action="detail"]')].map((b) => b.textContent.trim()),
  }));
  check('再次点击「详情」收起行内详情并恢复按钮状态',
    closed.openCount === 0 && closed.inlineCount === 0 && closed.detailTexts.every((t) => t === '详情'),
    JSON.stringify(closed));

  // 7) 移动端视口：行内详情展开后不横向溢出，箭头保持可见
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(120);
  await page.click('lut-camera .lut-cam-item:nth-child(2) [data-action="detail"]');
  await page.waitForFunction(() => {
    const item = document.querySelector('lut-camera .lut-cam-item.open');
    return item && item.querySelectorAll('.lut-cam-look-row').length === 2;
  }, { timeout: 6000 });
  const mobile = await page.evaluate(() => {
    const detail = document.querySelector('lut-camera .lut-cam-item.open .lut-cam-inline');
    const arrows = detail ? [...detail.querySelectorAll('.lut-cam-look-row .lut-arrow-btn')] : [];
    const rect = detail ? detail.getBoundingClientRect() : null;
    return {
      docOverflow: Math.ceil(document.documentElement.scrollWidth - document.documentElement.clientWidth),
      detailOverflow: detail ? Math.ceil(detail.scrollWidth - detail.clientWidth) : 99,
      detailLeft: rect ? Math.round(rect.left) : -1,
      detailRight: rect ? Math.round(rect.right) : -1,
      arrowCount: arrows.length,
      arrowsVisible: arrows.length === 4 && arrows.every((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.right <= window.innerWidth && r.left >= 0;
      }),
    };
  });
  check('移动端 390px 展开行内详情无横向溢出且 ↑/↓ 箭头均可见',
    mobile.docOverflow <= 1 && mobile.detailOverflow <= 1 && mobile.detailLeft >= 0 && mobile.detailRight <= 390
      && mobile.arrowCount === 4 && mobile.arrowsVisible,
    JSON.stringify(mobile));

  check('本场景无 pageerror / console.error',
    errors.filter((e) => !/Failed to load resource|mock: no route|\[settings\] 检查更新失败/.test(e)).length === 0, errors.join(' | '));
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v044_camera_inline_update.png'), fullPage: true });
  await context.close();
  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); try { server.close(); } catch (_) {} process.exit(1); });
