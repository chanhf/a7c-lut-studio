// v0.2.4 UI 回归：扫码优先直连相机热点（即使已连其他 Wi-Fi）/ NFC 默认处理诊断 / 作者 Evan 与版本号
// 运行：node test/ui_v024_check.cjs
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

async function newPage(browser, setup, viewport) {
  const context = await browser.newContext({ viewport: viewport || { width: 1280, height: 1000 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript({ path: MOCK_INIT });
  if (setup) await page.addInitScript(setup);
  await page.goto('http://127.0.0.1:8774/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.waitForTimeout(150);
  return { context, page, errors };
}

async function openConnect(page) {
  await page.click('[data-page="transfer"] [data-open="transfer-connect"]');
  await page.waitForSelector('lut-transfer-connect [data-role="qr"]', { state: 'visible' });
}

(async () => {
  await new Promise((r) => server.listen(8774, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: EDGE, headless: true,
    args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
  });

  // A. 已连其他 Wi-Fi 时扫码：W01 也必须走 joinWifi（WifiNetworkSpecifier），而不是系统添加网络弹窗
  {
    const { context, page, errors } = await newPage(browser);
    await openConnect(page);
    await page.click('lut-transfer-connect [data-role="qr"]');
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return g && g.offsetParent !== null && g.querySelectorAll('.lut-photo-card').length === 3
        && g.querySelector('[data-role="reading"]')?.hidden === true;
    }, { timeout: 9000 });
    const info = await page.evaluate(() => {
      const log = window.__mockLog || [];
      let link = {}; try { link = JSON.parse(localStorage.getItem('a7clut.cameraLink.v1') || '{}'); } catch (_) {}
      const rawSaved = localStorage.getItem('a7clut.cameraLink.v1') || '';
      const logs = (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail || ''}`);
      return {
        join: log.filter((x) => x.kind === 'joinWifi'), legacy: log.filter((x) => x.kind === 'wifi'),
        link, rawSaved, logs,
        sub: document.querySelector('.lut-page[data-page="transfer"] [data-subtitle]')?.textContent.trim(),
      };
    });
    check('扫码 W01 优先走 joinWifi 直连相机热点（不依赖系统添加网络弹窗）',
      info.join.length === 1 && info.legacy.length === 0 && info.join[0].ssid === 'DIRECT-ABC123:ILCE-7C' && info.join[0].pwdLen === 8,
      JSON.stringify({ join: info.join, legacy: info.legacy }));
    check('扫码直连热点后自动读取相册并写入连接记录',
      info.sub === '相机相册' && info.link.ssid === 'DIRECT-ABC123:ILCE-7C' && info.link.format === 'W01', JSON.stringify({ sub: info.sub, link: info.link }));
    check('扫码热点密码不写入 localStorage', !/pass1234|password/.test(info.rawSaved), info.rawSaved);
    check('扫码直连日志包含 wifi.request / wifi.confirmed',
      info.logs.some((x) => x.includes('camera-link:wifi.request')) && info.logs.some((x) => x.includes('camera-link:wifi.confirmed')), '');
    check('A 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // B. NFC 默认处理被其它应用占用时，连接页给出明确提示 + NFC 设置按钮
  {
    const { context, page, errors } = await newPage(browser, () => {
      const orig = window.AndroidLut.nfcStatus.bind(window.AndroidLut);
      window.AndroidLut.nfcStatus = () => JSON.stringify({
        available: true, enabled: true, self: 'com.chanhf.a7clut',
        defaultPackage: 'com.sony.imagingedge', defaultLabel: 'Imaging Edge Mobile',
        handlers: ['com.chanhf.a7clut', 'com.sony.imagingedge'],
      });
      window.AndroidLut.openNfcSettings = () => { window.__mockState.log.push({ kind: 'openNfcSettings' }); };
    });
    await openConnect(page);
    const ui = await page.evaluate(() => ({
      hint: document.querySelector('lut-transfer-connect [data-role="nfcHint"]')?.textContent.trim(),
      fix: document.querySelector('lut-transfer-connect [data-role="nfcFix"]')?.textContent.trim(),
    }));
    check('NFC 被 IEM 设为默认时提示用户清除默认/选择索创', /Imaging Edge Mobile/.test(ui.hint || '') && /默认/.test(ui.hint || ''), ui.hint);
    check('连接页有「NFC 设置」按钮', ui.fix === 'NFC 设置', ui.fix);
    await page.click('lut-transfer-connect [data-role="nfcFix"]');
    const opened = await page.evaluate(() => (window.__mockLog || []).some((x) => x.kind === 'openNfcSettings'));
    check('点「NFC 设置」调用原生打开系统 NFC 设置', opened, '');
    check('B 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // C. 版本号 + 作者 Evan
  {
    const { context, page, errors } = await newPage(browser);
    const info = await page.evaluate(() => ({
      version: document.querySelector('#app-version')?.textContent.trim(),
      sub: document.querySelector('.lut-brand p')?.textContent.trim(),
    }));
    await page.click('#btn-settings');
    await page.waitForSelector('lut-settings .lut-about');
    const about = await page.evaluate(() => document.querySelector('lut-settings .lut-about')?.textContent.replace(/\s+/g, ' ').trim());
    check('顶栏版本号 v0.3.0 且品牌副标题显示作者 Evan', info.version === 'v0.3.0' && /作者 Evan/.test(info.sub || ''), JSON.stringify(info));
    check('设置页关于显示「索创 v0.3.0 · 作者：Evan」', /索创 v0\.3\.0/.test(about || '') && /作者：Evan/.test(about || ''), about);
    check('C 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // E. 相机 NFC 是无 NDEF 的 FeliCa 标签：冷启动也进入连接页，提示需改用二维码/手动连接（不再触发蓝牙唤醒）
  {
    const { context, page, errors } = await newPage(browser, () => {
      const payload = JSON.stringify({
        ok: true,
        tech: ['android.nfc.tech.NfcF', 'android.nfc.tech.Ndef'],
        records: [],
      });
      window.__mockState.pendingNfc = payload;
    });
    await page.waitForSelector('lut-transfer-connect [data-role="qr"]', { state: 'visible', timeout: 12000 });
    await page.waitForFunction(() => {
      const e = document.querySelector('lut-transfer-connect [data-role="linkError"]');
      return e && !e.hidden && /没有 Wi-Fi 连接信息/.test(e.textContent || '');
    }, { timeout: 6000 });
    const info = await page.evaluate(() => {
      const log = window.__mockLog || [];
      const logs = (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail || ''}`);
      return {
        ble: log.filter((x) => x.kind === 'bleWake'),
        join: log.filter((x) => x.kind === 'joinWifi'),
        error: document.querySelector('lut-transfer-connect [data-role="linkError"]')?.textContent.trim() || '',
        logs,
        version: document.querySelector('#app-version')?.textContent.trim(),
      };
    });
    check('NFC 无 NDEF 的 FeliCa 标签冷启动进入连接页并提示改用二维码/手动连接',
      info.ble.length === 0 && info.join.length === 0 && /没有 Wi-Fi 连接信息/.test(info.error) && /蓝牙唤醒已移除/.test(info.error) && info.logs.some((x) => x.includes('app:NFC 拉起')),
      JSON.stringify({ ble: info.ble, join: info.join, error: info.error, logs: info.logs.filter((x) => x.includes('NFC') || x.includes('nfc')).slice(0, 4) }));
    check('FeliCa 标签不会调用蓝牙或自动连热点', info.ble.length === 0 && info.join.length === 0, JSON.stringify({ ble: info.ble, join: info.join }));
    check('NFC 日志包含 tech=NfcF、cameraFeliCa 与 noCredential 标记',
      info.logs.some((x) => x.includes('nfc.tag') && x.includes('tech=NfcF')) && info.logs.some((x) => x.includes('nfc.cameraFeliCa')) && info.logs.some((x) => x.includes('transfer-connect:nfc.noCredential')), '');
    check('E 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // F. 实测 A7C NFC：application/x-sony-pmm 记录直接带 SSID/密码 + IEM AAR；直接连热点读相册
  {
    const { context, page, errors } = await newPage(browser, () => {
      window.__mockState.pendingNfc = JSON.stringify({
        ok: true,
        tech: ['android.nfc.tech.NfcF', 'android.nfc.tech.Ndef'],
        records: [
          { tnf: 4, type: 'application/x-sony-pmm', payload: 'AAEAARAQAAATRElSRUNULWF6RTE6SUxDRS03QxABAAhERU1PMTIzNA==' },
          { tnf: 4, type: 'android.com:pkg', payload: 'Y29tLnNvbnkucGxheW1lbW9yaWVzLm1vYmlsZQ==' },
        ],
      });
    });
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return g && g.offsetParent !== null && g.querySelectorAll('.lut-photo-card').length === 3
        && g.querySelector('[data-role="reading"]')?.hidden === true;
    }, { timeout: 12000 });
    const info = await page.evaluate(() => {
      const log = window.__mockLog || [];
      const logs = (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail || ''}`);
      return {
        ble: log.filter((x) => x.kind === 'bleWake'),
        join: log.filter((x) => x.kind === 'joinWifi'),
        logs,
      };
    });
    check('A7C 的 application/x-sony-pmm 标签解析为 Wi-Fi 并自动直连',
      info.join.length === 1 && info.join[0].ssid === 'DIRECT-azE1:ILCE-7C' && info.join[0].pwdLen === 8 && info.ble.length === 0,
      JSON.stringify({ join: info.join, ble: info.ble, logs: info.logs.filter((x) => x.includes('nfc') || x.includes('wifi')) }));
    check('A7C NFC 日志显示 SONY-PMM 解析成功', info.logs.some((x) => x.includes('nfc.parsed') && x.includes('SONY-PMM') && x.includes('DIRECT-azE1:ILCE-7C')), '');
    check('F 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // D. 390px 手机视口：连接页新增 NFC 设置按钮与品牌作者不产生横向溢出
  {
    const { context, page, errors } = await newPage(browser, null, { width: 390, height: 844 });
    const home = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth - window.innerWidth, sub: document.querySelector('.lut-brand p')?.textContent.trim() }));
    await openConnect(page);
    const connect = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      fixVisible: !!document.querySelector('lut-transfer-connect [data-role="nfcFix"]')?.offsetParent,
    }));
    await page.screenshot({ path: path.join(TEST_DIR, 'ui_v024_mobile_connect.png'), fullPage: true });
    check('移动端传图首页无横向溢出，作者副标题正常显示', home.overflow <= 0 && /作者 Evan/.test(home.sub || ''), JSON.stringify(home));
    check('移动端连接页无横向溢出且 NFC 设置按钮可见', connect.overflow <= 0 && connect.fixVisible, JSON.stringify(connect));
    check('D 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); try { server.close(); } catch (_) {} process.exit(1); });