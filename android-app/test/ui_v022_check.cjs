// v0.2.2 UI 回归：RAW 全部可下（未单列 RAW 的照片按 ORG 通道尝试）/ 已下载原生文件对账 / 点开 / 删除确认 / 改名索创 / 设置页致谢
// 运行：node test/ui_v022_check.cjs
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
  '.css': 'text/css; charset=utf-8', '.raw': 'application/octet-stream', '.bin': 'application/octet-stream',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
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
(async () => {
  await new Promise((r) => server.listen(8773, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript({ path: MOCK_INIT });
  await page.goto('http://127.0.0.1:8773/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.waitForTimeout(150);

  // 1. 改名「索创」
  let info = await page.evaluate(() => ({
    title: document.title,
    h1: document.querySelector('.lut-brand h1')?.textContent.trim(),
    mark: document.querySelector('.lut-brand-mark')?.textContent.trim(),
    version: document.querySelector('#app-version')?.textContent.trim(),
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  }));
  check('App 改名「索创」（标题/品牌/版本 v0.3.11）', info.title === '索创' && info.h1 === '索创' && info.version === 'v0.3.11', JSON.stringify(info));
  check('桌面端无横向溢出', info.overflow <= 0, `overflow=${info.overflow}`);

  // 2. 设置页致谢
  await page.click('#btn-settings');
  await page.waitForSelector('lut-settings');
  await page.waitForTimeout(120);
  info = await page.evaluate(() => {
    const s = document.querySelector('lut-settings');
    const ths = [...s.querySelectorAll('.lut-thanks-text')].map((e) => e.textContent.replace(/\s+/g, ' ').trim());
    const th = ths.join('\n') || '';
    const about = s.querySelector('.lut-about')?.textContent.replace(/\s+/g, ' ').trim() || '';
    return { th, thCount: ths.length, about };
  });
  check('设置页有致谢卡片（王总、郑星星儿、cmsang、a7c 交流群开发者们）', ['王总', '郑星星儿', 'cmsang', 'a7c 交流群开发者们', '夜以继日', '开发和测试'].every((k) => info.th.includes(k)), info.th);
  check('致谢恢复为最初单段文案，不再追加「上游开源致谢」', info.thCount === 1 && !/上游开源致谢|edwardvon|kalicyh|Zephyr73|nolan2628/.test(info.th), `paragraphs=${info.thCount}`);
  check('设置页关于显示「索创」、版本号与作者 Evan', info.about.includes('索创') && info.about.includes('v0.3.11') && info.about.includes('作者：Evan'), info.about);
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v022_settings.png'), fullPage: true });
  await page.click('[data-page="settings"] [data-back]');
  await page.waitForTimeout(150);

  // 3. 相册：RAW 总能显示（未标注 RAW 的照片按 ORG 通道尝试）
  await page.click('[data-page="transfer"] [data-open="transfer-connect"]');
  await page.waitForSelector('lut-transfer-connect [data-role="connect"]', { state: 'visible' });
  await page.click('lut-transfer-connect [data-role="connect"]');
  await page.waitForFunction(() => {
    const g = document.querySelector('lut-transfer-gallery');
    return g && g.offsetParent !== null && g.querySelectorAll('.lut-photo-card').length === 3
      && g.querySelector('[data-role="reading"]')?.hidden === true;
  }, { timeout: 15000 });
  info = await page.evaluate(() => {
    const g = document.querySelector('lut-transfer-gallery');
    const cards = [...g.querySelectorAll('.lut-photo-card')].map((c) => ({
      name: c.querySelector('.lut-photo-name')?.textContent.trim(),
      badges: [...c.querySelectorAll('.lut-tag')].map((t) => t.textContent.trim()).join('+'),
      rawDisabled: c.querySelector('[data-dl="raw"]')?.disabled,
      rawTitle: c.querySelector('[data-dl="raw"]')?.getAttribute('title') || '',
    }));
    const logs = (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail}`);
    return { cards, rawLog: logs.filter((x) => x.startsWith('dlna:normalize.raw:')).pop() || '' };
  });
  check('相册 3 张照片的 RAW 按钮都显示且可用', info.cards.length === 3 && info.cards.every((c) => c.rawDisabled === false && c.badges.includes('RAW')), JSON.stringify(info.cards.map((c) => [c.name, c.badges, c.rawDisabled])));
  check('未标注 RAW 的照片提示按 ORG 通道尝试', /ORG 通道尝试/.test(info.cards[0].rawTitle), info.cards[0].rawTitle);
  check('组件日志记录 RAW 识别结果（rawEntry=2 raw=3 rawDerived=1）', /photos=3 rawEntry=2 raw=3 rawDerived=1/.test(info.rawLog), info.rawLog);

  // 4. 单张下载 RAW（DSC09837）写入实际文件 + localStorage 记录
  await page.click('lut-transfer-gallery .lut-photo-card[data-id="DSC09837"] [data-dl="raw"]');
  await page.waitForFunction(() => {
    const c = document.querySelector('lut-transfer-gallery .lut-photo-card[data-id="DSC09837"]');
    return c && c.querySelector('[data-prog]')?.classList.contains('is-done');
  }, { timeout: 8000 });

  // 5. 已下载：手机里已有但无记录的 RAW（DSC09998.ARW）也要显示出来；点开 / 删除确认 / 真正删除
  await page.evaluate(() => {
    window.__mockState.files['DSC09998.ARW'] = {
      name: 'DSC09998.ARW', size: 1048576, time: Date.now() - 3600000,
      path: '下载/A7CLUT/DSC09998.ARW', mime: 'image/x-sony-arw',
    };
  });
  await page.click('.lut-page[data-page="transfer"] [data-back]');
  await page.waitForSelector('[data-page="transfer"] .lut-tile-grid', { state: 'visible' });
  await page.click('[data-page="transfer"] [data-open="transfer-files"]');
  await page.waitForSelector('lut-transfer-files');
  await page.waitForFunction(() => document.querySelectorAll('lut-transfer-files .lut-file-row').length >= 2, { timeout: 4000 });
  await page.waitForTimeout(200);
  info = await page.evaluate(() => {
    const f = document.querySelector('lut-transfer-files');
    return {
      names: [...f.querySelectorAll('.lut-file-row')].map((r) => r.dataset.name),
      summary: f.querySelector('[data-role="summary"]')?.textContent || '',
      row09998: {
        icon: f.querySelector('.lut-file-row[data-name="DSC09998.ARW"] .lut-file-icon')?.className || '',
        buttons: [...f.querySelectorAll('.lut-file-row[data-name="DSC09998.ARW"] [data-act]')].map((b) => b.textContent.trim()),
      },
    };
  });
  check('已下载与手机「下载/A7CLUT」实际文件对账：无记录的 RAW 也显示', info.names.includes('DSC09998.ARW') && info.names.includes('DSC09837.ARW'), info.names.join(', '));
  check('已下载摘要统计 RAW（RAW 2）', /RAW 2/.test(info.summary), info.summary);
  check('已下载每行有 打开 / 删除 按钮', info.row09998.icon.includes('raw') && info.row09998.buttons.includes('打开') && info.row09998.buttons.includes('删除'), JSON.stringify(info.row09998));
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v022_files.png'), fullPage: true });

  // 点开文件
  await page.click('lut-transfer-files .lut-file-row[data-name="DSC09998.ARW"] .lut-file-open');
  await page.waitForTimeout(120);
  // 删除：第一次点击进入确认态，不删；第二次才真正删除
  await page.click('lut-transfer-files .lut-file-row[data-name="DSC09998.ARW"] [data-act="delete"]');
  await page.waitForTimeout(80);
  const arm = await page.evaluate(() => {
    const row = document.querySelector('lut-transfer-files .lut-file-row[data-name="DSC09998.ARW"]');
    return {
      armed: row?.classList.contains('is-armed'),
      btnText: row?.querySelector('[data-act="delete"]')?.textContent.trim(),
      stillThere: !!window.__mockState.files['DSC09998.ARW'],
    };
  });
  check('删除第一次点击只进入确认态（不直接删文件）', arm.armed === true && arm.btnText === '确认删除？' && arm.stillThere === true, JSON.stringify(arm));
  await page.click('lut-transfer-files .lut-file-row[data-name="DSC09998.ARW"] [data-act="delete"]');
  await page.waitForFunction(() => !document.querySelector('lut-transfer-files .lut-file-row[data-name="DSC09998.ARW"]'), { timeout: 4000 });
  await page.waitForTimeout(150);
  info = await page.evaluate(() => ({
    log: window.__mockLog.filter((x) => x.kind === 'openDownload' || x.kind === 'deleteDownload').map((x) => `${x.kind}:${x.name}`),
    files: Object.keys(window.__mockState.files || {}),
    rows: [...document.querySelectorAll('lut-transfer-files .lut-file-row')].map((r) => r.dataset.name),
    records: JSON.parse(localStorage.getItem('a7clut.downloadRecords.v1') || '{"items":[]}').items.map((r) => r.fileName),
  }));
  check('点开文件调用原生打开（openDownload）', info.log.includes('openDownload:DSC09998.ARW'), info.log.join(', '));
  check('确认后删除手机里的实际 RAW 文件并同步移除记录', info.log.includes('deleteDownload:DSC09998.ARW') && !info.files.includes('DSC09998.ARW') && !info.rows.includes('DSC09998.ARW') && !info.records.includes('DSC09998.ARW'), JSON.stringify(info));
  check('其它已下载文件不受影响', info.rows.includes('DSC09837.ARW') && info.files.includes('DSC09837.ARW'), info.rows.join(', '));
  check('无 pageerror / console.error', errors.length === 0, errors.join(' | '));

  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); try { server.close(); } catch (_) {} process.exit(1); });