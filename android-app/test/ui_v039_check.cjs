// v0.3.11 UI 回归：索创恢复蓝牙唤醒（BLE 8000CC00）并能唤醒热点 → 5GHz 优先连接 → 读取相册
// 运行：node test/ui_v039_check.cjs
const { chromium } = require('C:/Users/ccchf/AppData/Local/Doubao/User Data/Profile 2/.doubao/agent_mode/workspace/ui_test_runner/node_modules/playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');

const APP = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App';
const ROOT = path.join(APP, 'app/src/main/assets/www');
const TEST_DIR = path.join(APP, 'test');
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

async function newPage(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript({ path: MOCK_INIT });
  await page.goto('http://127.0.0.1:8774/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.waitForTimeout(150);
  return { context, page, errors };
}

async function openConnect(page) {
  await page.click('[data-page="transfer"] [data-open="transfer-connect"]');
  await page.waitForSelector('lut-transfer-connect [data-role="ble"]', { state: 'visible' });
}

(async () => {
  const main = fs.readFileSync(path.join(APP, 'app/src/main/java/com/chanhf/a7clut/MainActivity.java'), 'utf8');
  const ble = fs.readFileSync(path.join(APP, 'app/src/main/java/com/chanhf/a7clut/SonyBleWake.java'), 'utf8');
  const manifest = fs.readFileSync(path.join(APP, 'app/src/main/AndroidManifest.xml'), 'utf8');
  const bridgeJs = fs.readFileSync(path.join(ROOT, 'js/core/bridge.js'), 'utf8');
  const cameraLinkJs = fs.readFileSync(path.join(ROOT, 'js/core/camera_link.js'), 'utf8');
  const connectJs = fs.readFileSync(path.join(ROOT, 'js/components/lut-transfer-connect.js'), 'utf8');
  check('原生 SonyBleWake 存在并实现 BLE 8000CC00 流程（CC01/CC05 通知 + CC06/CC07 读取 + 超时/取消）',
    /8000cc00-cc00-ffff-ffff-ffffffffffff/.test(ble)
    && /0000cc01-0000-1000-8000-00805f9b34fb/.test(ble)
    && /0000cc05-0000-1000-8000-00805f9b34fb/.test(ble)
    && /0000cc06-0000-1000-8000-00805f9b34fb/.test(ble)
    && /0000cc07-0000-1000-8000-00805f9b34fb/.test(ble)
    && /enableNextNotify/.test(ble) && /pollCredentials/.test(ble)
    && /public void cancel\(\)/.test(ble) && /WAKE_TIMEOUT_MS/.test(ble), '');
  check('MainActivity 恢复 bleWake 桥、蓝牙权限请求与生命周期清理',
    /public void bleWake\(final String id\)/.test(main)
    && /requestBleAndWake/.test(main) && /BLUETOOTH_SCAN/.test(main)
    && /BLUETOOTH_CONNECT/.test(main) && /REQ_BLE_PERM/.test(main)
    && /onBleWake/.test(main) && /onBleLog/.test(main)
    && /bleWake\.cancel\(\)/.test(main), '');
  check('Manifest 声明 BLE 权限与特性（兼容 Android 12+ 与旧版）',
    /BLUETOOTH_SCAN/.test(manifest) && /BLUETOOTH_CONNECT/.test(manifest)
    && /BLUETOOTH" android:maxSdkVersion="30"/.test(manifest)
    && /ACCESS_FINE_LOCATION" android:maxSdkVersion="30"/.test(manifest)
    && /android.hardware.bluetooth_le/.test(manifest), '');
  check('轮询/步骤日志只写调试日志，不刷到连接页状态（原生轮询用 logQuiet，前端 onBleLog 不改状态）',
    /logQuiet\("读取 CC06 SSID=\(空\)"\)/.test(ble)
    && /logQuiet\("读取 CC07 密码=\(空\)"\)/.test(ble)
    && /只写调试日志/.test(connectJs)
    && !/_setLinkStatus\(d\.message\)/.test(connectJs), '');
  check('JS 桥与连接编排已恢复 BLE 事件、按钮与 FeliCa 回退',
    /export function bleWake\(/.test(bridgeJs) && /onBleWake/.test(bridgeJs) && /onBleLog/.test(bridgeJs)
    && /export async function bleWakeAndConnect/.test(cameraLinkJs)
    && /nfc\.cameraFeliCa[\s\S]*?改走蓝牙唤醒/.test(cameraLinkJs), '');

  await new Promise((r) => server.listen(8774, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: EDGE, headless: true,
    args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
  });

  // A. 连接页点击「蓝牙唤醒并连接」→ joinWifi 5GHz → 相册
  {
    const { context, page, errors } = await newPage(browser);
    await openConnect(page);
    const ui = await page.evaluate(() => ({
      btn: document.querySelector('lut-transfer-connect [data-role="ble"]')?.textContent.trim() || '',
      hint: document.querySelector('lut-transfer-connect .lut-link-head .lut-hint')?.textContent.trim() || '',
    }));
    check('连接页显示「蓝牙唤醒并连接」按钮并提示蓝牙需要新版机身模组', ui.btn.includes('蓝牙唤醒并连接') && /蓝牙/.test(ui.hint) && /新版机身模组/.test(ui.hint), JSON.stringify(ui));
    const n0 = await page.evaluate(() => (window.__mockLog || []).length);
    await page.click('lut-transfer-connect [data-role="ble"]');
    await page.waitForTimeout(28);
    const mid = await page.evaluate(() => {
      const b = document.querySelector('lut-transfer-connect [data-role="ble"]');
      const s = document.querySelector('lut-transfer-connect [data-role="linkStatus"]');
      const logs = (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail || ''}`);
      return { btn: (b?.textContent || '').trim(), status: (s?.textContent || '').trim(), logs };
    });
    check('BLE 进行中界面状态保持简洁提示，不回显轮询/步骤日志',
      /正在唤醒，首次请先在相机蓝牙设置配对。/.test(mid.btn + ' ' + mid.status) && !/GATT|读取 CC06|开启 CC0/.test(mid.btn + ' ' + mid.status),
      JSON.stringify({ btn: mid.btn, status: mid.status }));
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return g && g.offsetParent !== null && g.querySelectorAll('.lut-photo-card').length === 3
        && g.querySelector('[data-role="reading"]')?.hidden === true;
    }, { timeout: 9000 });
    const info = await page.evaluate((start) => {
      const log = (window.__mockLog || []).slice(start);
      const logs = (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail || ''}`);
      const rawSaved = localStorage.getItem('a7clut.cameraLink.v1') || '';
      return { log, logs, rawSaved };
    }, n0);
    const bleCalls = info.log.filter((x) => x.kind === 'bleWake');
    const joins = info.log.filter((x) => x.kind === 'joinWifi');
    check('点击蓝牙唤醒会调用原生 bleWake → 使用读到的热点凭据 joinWifi（优先 5GHz 通道）',
      bleCalls.length >= 1 && joins.length === 1 && joins[0].ssid === 'DIRECT-BLE:ILCE-7C' && joins[0].pwdLen === 8,
      JSON.stringify({ bleCalls, joins }));
    check('BLE 步骤日志实时写入组件日志（ble:wake.log / camera-link:ble.ok）',
      info.logs.some((x) => x.includes('ble:wake.log')) && info.logs.some((x) => x.includes('camera-link:ble.start'))
      && info.logs.some((x) => x.includes('camera-link:ble.ok')), info.logs.filter((x) => /ble/.test(x)).slice(0, 6).join(' ; '));
    check('蓝牙唤醒连接过程中热点密码不写入 localStorage', !/blepass8|password/.test(info.rawSaved), info.rawSaved);
    check('A 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // B. 相机 NFC（FeliCa 无 NDEF）→ 自动走蓝牙唤醒 → 相册
  {
    const { context, page, errors } = await newPage(browser);
    await openConnect(page);
    const n0 = await page.evaluate(() => (window.__mockLog || []).length);
    await page.evaluate(() => {
      window.__lutNative.onNfcTag(JSON.stringify({ records: [], tech: ['android.nfc.tech.NfcF'] }));
    });
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return g && g.offsetParent !== null && g.querySelectorAll('.lut-photo-card').length === 3
        && g.querySelector('[data-role="reading"]')?.hidden === true;
    }, { timeout: 9000 });
    const info = await page.evaluate((start) => {
      const log = (window.__mockLog || []).slice(start);
      const logs = (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail || ''}`);
      return { log, logs };
    }, n0);
    check('相机 FeliCa 标签无 NDEF 时自动触发蓝牙唤醒并连接',
      info.log.some((x) => x.kind === 'bleWake') && info.log.some((x) => x.kind === 'joinWifi' && x.ssid === 'DIRECT-BLE:ILCE-7C')
      && info.logs.some((x) => x.includes('transfer-connect:nfc.bleTrigger')), JSON.stringify(info.log.filter((x) => /ble|join/.test(x.kind))));
    check('B 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); try { server.close(); } catch (_) {} process.exit(1); });