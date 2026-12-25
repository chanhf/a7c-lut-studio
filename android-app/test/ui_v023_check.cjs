// v0.3.0 UI 回归：蓝牙唤醒移除 / 扫码连接 / NFC 冷启动拉起 / 传图第三项 J+R
// 运行：node test/ui_v023_check.cjs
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

function wscB64(ssid, pass) {
  const out = [];
  const add = (type, str) => {
    const d = Buffer.from(str, 'utf8');
    out.push((type >> 8) & 0xff, type & 0xff, (d.length >> 8) & 0xff, d.length & 0xff, ...d);
  };
  add(0x1045, ssid);
  add(0x1027, pass);
  return Buffer.from(out).toString('base64');
}

const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(path.normalize(ROOT)) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(p).pipe(res);
});

async function newPage(browser, { pendingNfc = '' } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript({ path: MOCK_INIT });
  if (pendingNfc) {
    await page.addInitScript((p) => {
      window.__mockState.pendingNfc = JSON.stringify({ records: [{ tnf: 2, type: 'application/vnd.wfa.wsc', payload: p }] });
    }, pendingNfc);
  }
  await page.goto('http://127.0.0.1:8773/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.waitForTimeout(150);
  return { context, page, errors };
}

async function openConnect(page) {
  await page.click('[data-page="transfer"] [data-open="transfer-connect"]');
  await page.waitForSelector('lut-transfer-connect [data-role="qr"]', { state: 'visible' });
}

(async () => {
  await new Promise((r) => server.listen(8773, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: EDGE, headless: true,
    args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
  });

  // ============ A. 蓝牙入口已移除 → 扫码连接 → 相册第三项 J+R ============
  {
    const { context, page, errors } = await newPage(browser);
    await openConnect(page);
    const ui = await page.evaluate(() => ({
      ble: document.querySelector('lut-transfer-connect [data-role="ble"]') ? true : false,
      hint: document.querySelector('lut-transfer-connect .lut-link-head .lut-hint')?.textContent.trim(),
      nfc: document.querySelector('lut-transfer-connect [data-role="nfcHint"]')?.textContent.trim(),
    }));
    check('连接页已移除「蓝牙唤醒并连接」按钮，提示 5GHz 优先且保留 NFC', !ui.ble && !/蓝牙/.test(ui.hint || '') && /5GHz/.test(ui.hint || '') && /NFC/.test(ui.hint || ''), JSON.stringify(ui));
    check('NFC 提示不再要求 App 必须在前台', /未开 App 也会拉起/.test(ui.nfc || ''), ui.nfc);

    const n0 = await page.evaluate(() => (window.__mockLog || []).length);
    await page.click('lut-transfer-connect [data-role="qr"]');
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return g && g.offsetParent !== null && g.querySelectorAll('.lut-photo-card').length === 3
        && g.querySelector('[data-role="reading"]')?.hidden === true;
    }, { timeout: 9000 });
    const qrInfo = await page.evaluate((start) => {
      const log = (window.__mockLog || []).slice(start);
      const logs = (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail || ''}`);
      let link = {}; try { link = JSON.parse(localStorage.getItem('a7clut.cameraLink.v1') || '{}'); } catch (_) {}
      const rawSaved = localStorage.getItem('a7clut.cameraLink.v1') || '';
      return { log, logs, link, rawSaved };
    }, n0);
    const sleeps = qrInfo.log.filter((x) => x.kind === 'bleWake');
    const joins = qrInfo.log.filter((x) => x.kind === 'joinWifi');
    check('扫码走 Wi-Fi 直连相机热点，不再调用蓝牙唤醒', sleeps.length === 0 && joins.length === 1 && joins[0].ssid === 'DIRECT-ABC123:ILCE-7C' && joins[0].pwdLen === 8, JSON.stringify({ ble: sleeps.length, joins }));
    check('扫码直连后自动读取 DLNA 相册（3 张）', qrInfo.link.ssid === 'DIRECT-ABC123:ILCE-7C' && qrInfo.link.format === 'W01', JSON.stringify(qrInfo.link));
    check('扫码直连过程写入组件日志（加入热点 + 成功）', qrInfo.logs.some((x) => x.includes('camera-link:wifi.joinStart')) && qrInfo.logs.some((x) => x.includes('camera-link:wifi.joinResult')) && qrInfo.logs.some((x) => x.includes('camera-link:wifi.confirmed')), qrInfo.logs.filter((x) => x.includes('wifi')).slice(0, 4).join(' ; '));
    check('相机热点密码不写入 localStorage', !/pass1234|password/.test(qrInfo.rawSaved), qrInfo.rawSaved);

    const seg = await page.evaluate(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return [...g.querySelectorAll('[data-role="fmtSeg"] button')].map((b) => ({ mode: b.dataset.mode, text: b.textContent.trim(), title: b.title || '' }));
    });
    check('传图相册批量格式第三项已改为 J+R（不再是 +RAW）', seg.length === 3 && seg[2].mode === 'both' && seg[2].text === 'J+R' && !seg.some((s) => /\+RAW/.test(s.text)), JSON.stringify(seg));

    // 选一张 + J+R 模式：批量按钮文案应为 J+R
    await page.click('lut-transfer-gallery .lut-photo-card [data-act="toggle"]');
    await page.click('lut-transfer-gallery [data-role="fmtSeg"] [data-mode="both"]');
    await page.waitForTimeout(80);
    const bulk = await page.evaluate(() => document.querySelector('lut-transfer-gallery [data-role="dlSel"]')?.textContent.trim());
    check('批量下载按钮显示 J+R', /J\+R/.test(bulk || ''), bulk);

    // 从相册返回：应回到传图首页（连接页历史项已被替换）
    await page.click('.lut-page[data-page="transfer"] [data-back]');
    await page.waitForSelector('[data-page="transfer"] .lut-tile-grid', { state: 'visible' });
    check('扫码连接进入相册后，返回键回到传图首页', true, '');
    check('A 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // ============ B. NFC 冷启动拉起：不点任何按钮直接连接 ============
  {
    const wsc = wscB64('DIRECT-COLD:ILCE-7C', 'coldpass1');
    const { context, page, errors } = await newPage(browser, { pendingNfc: wsc });
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return g && g.offsetParent !== null && g.querySelectorAll('.lut-photo-card').length === 3
        && g.querySelector('[data-role="reading"]')?.hidden === true;
    }, { timeout: 9000 });
    const cold = await page.evaluate(() => {
      const logs = (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail || ''}`);
      const wifis = (window.__mockLog || []).filter((x) => x.kind === 'wifi' || x.kind === 'joinWifi');
      const sub = document.querySelector('.lut-page[data-page="transfer"] [data-subtitle]')?.textContent.trim();
      return { logs, wifis, sub };
    });
    check('NFC 冷启动直接拉起并自动连接相机（无需点按钮）', cold.sub === '相机相册' && cold.wifis.some((w) => w.ssid === 'DIRECT-COLD:ILCE-7C'), JSON.stringify({ sub: cold.sub, wifis: cold.wifis }));
    check('冷启动日志包含 NFC 拉起与标签解析', cold.logs.some((x) => x.includes('app:NFC 拉起')) && cold.logs.some((x) => x.includes('camera-link:nfc.parsed')), cold.logs.filter((x) => /NFC 拉起|nfc\./.test(x)).join(' ; '));

    // 冷启动进入相册后返回，应回到传图首页而不是退出
    await page.click('.lut-page[data-page="transfer"] [data-back]');
    await page.waitForSelector('[data-page="transfer"] .lut-tile-grid', { state: 'visible' });
    check('NFC 冷启动连接后，返回键回到传图首页', true, '');
    check('B 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // ============ C. 任意页面收到 NFC 标签：自动切到连接页并连接 ============
  {
    const { context, page, errors } = await newPage(browser);
    await page.click('.lut-tab[data-tab="lut"]');
    await page.waitForTimeout(100);
    const wsc = wscB64('DIRECT-ANY:ILCE-7C', 'anypass12');
    await page.evaluate((payloadB64) => {
      window.__lutNative.onNfcTag(JSON.stringify({ records: [{ tnf: 2, type: 'application/vnd.wfa.wsc', payload: payloadB64 }] }));
    }, wsc);
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return g && g.offsetParent !== null && g.querySelectorAll('.lut-photo-card').length === 3;
    }, { timeout: 9000 });
    const any = await page.evaluate(() => ({
      page: document.querySelector('.lut-tab.is-active')?.dataset.tab || document.querySelector('.lut-page[data-page="transfer"]')?.hidden === false ? 'transfer' : '',
      sub: document.querySelector('.lut-page[data-page="transfer"] [data-subtitle]')?.textContent.trim(),
      wifis: (window.__mockLog || []).filter((x) => x.kind === 'wifi' || x.kind === 'joinWifi'),
    }));
    check('在其它页收到 NFC 标签会自动切到传图并连接相册', any.page === 'transfer' && any.sub === '相机相册' && any.wifis.some((w) => w.ssid === 'DIRECT-ANY:ILCE-7C'), JSON.stringify({ page: any.page, sub: any.sub, wifis: any.wifis }));
    check('C 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); try { server.close(); } catch (_) {} process.exit(1); });