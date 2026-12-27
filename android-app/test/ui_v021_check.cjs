// v0.2.1 UI 回归：相册边读边显示 / 缩略图 WebView 直连 / 扫码连接（W01 Wi-Fi + CAMERA IP）/ NFC（WSC + 未识别标签日志）
// 运行：node test/ui_v021_check.cjs
const { chromium } = require('C:/Users/ccchf/AppData/Local/Doubao/User Data/Profile 2/.doubao/agent_mode/workspace/ui_test_runner/node_modules/playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App/app/src/main/assets/www';
const TEST_DIR = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App/test';
const MOCK_INIT = path.join(TEST_DIR, 'mock_camera_init.js');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const TINY_JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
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

function b64(bytes) { return Buffer.from(bytes).toString('base64'); }
function wscB64(ssid, pass) {
  const out = [];
  const add = (type, str) => {
    const d = Buffer.from(str, 'utf8');
    out.push((type >> 8) & 0xff, type & 0xff, (d.length >> 8) & 0xff, d.length & 0xff, ...d);
  };
  add(0x1045, ssid);
  add(0x1027, pass);
  return b64(out);
}

const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(path.normalize(ROOT)) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(p).pipe(res);
});

async function newPage(browser, { progressive = false, direct = false, viewport = { width: 1280, height: 1000 } } = {}) {
  const context = await browser.newContext({ viewport, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  const directHits = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  if (progressive) await page.addInitScript(() => { window.__MOCK_PROGRESSIVE__ = true; });
  if (direct) {
    await page.addInitScript(() => { window.__lutNativeCaps = { directThumb: true }; });
    await page.route('http://192.168.122.1:64321/**', async (route) => {
      directHits.push(route.request().url());
      await route.fulfill({ status: 200, contentType: 'image/jpeg', body: TINY_JPEG });
    });
  }
  await page.addInitScript({ path: MOCK_INIT });
  await page.goto('http://127.0.0.1:8772/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.waitForTimeout(120);
  return { context, page, errors, directHits };
}

async function openConnect(page) {
  await page.click('[data-page="transfer"] [data-open="transfer-connect"]');
  await page.waitForSelector('lut-transfer-connect [data-role="connect"]', { state: 'visible' });
}

// 相册返回键回到传图四宫格（连接页已被替换掉历史项），再点进连接页
async function backToConnect(page) {
  await page.click('.lut-page[data-page="transfer"] [data-back]');
  await page.waitForSelector('[data-page="transfer"] .lut-tile-grid', { state: 'visible' });
  await openConnect(page);
}

async function endSession(page) {
  await page.waitForSelector('lut-transfer-connect [data-role="disconnect"]', { state: 'visible' });
  await page.click('lut-transfer-connect [data-role="disconnect"]');
  await page.waitForSelector('lut-transfer-connect [data-role="disconnect"]', { state: 'hidden' });
}

(async () => {
  await new Promise((r) => server.listen(8772, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: EDGE, headless: true,
    args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
  });

  // ============ A. 渐进读取 + 缩略图直连 ============
  {
    const { context, page, errors, directHits } = await newPage(browser, { progressive: true, direct: true });
    await openConnect(page);
    const info = await page.evaluate(() => ({
      qr: document.querySelector('lut-transfer-connect [data-role="qr"]')?.textContent.trim(),
      nfc: document.querySelector('lut-transfer-connect [data-role="nfcHint"]')?.textContent.trim(),
    }));
    check('连接页有扫码按钮与 NFC 状态提示', info.qr === '扫码连接相机' && /NFC：已就绪/.test(info.nfc || ''), JSON.stringify(info));

    const t0 = Date.now();
    await page.click('lut-transfer-connect [data-role="connect"]');
    // 点击后应立即切到相册二级页（哪怕第一张还没到）
    await page.waitForFunction(() => {
      const p = document.querySelector('.lut-page[data-page="transfer"]');
      return p && p.querySelector('[data-subtitle]')?.textContent.trim() === '相机相册'
        && !p.querySelector('[data-body="transfer"]')?.hidden;
    }, { timeout: 1500 });
    const tNav = Date.now() - t0;
    const pageNow = await page.evaluate(() => ({
      sub: document.querySelector('.lut-page[data-page="transfer"] [data-subtitle]')?.textContent.trim(),
      emptyText: document.querySelector('lut-transfer-gallery [data-role="empty"] p')?.textContent.trim(),
    }));
    check('点击连接立即进入相机相册页（不必等全部读完）', pageNow.sub === '相机相册' && tNav < 400, JSON.stringify({ ...pageNow, tNav }));

    // 第一批：2026-12-21 的 DSC09836 先出现，此时还在读取
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      const names = [...(g?.querySelectorAll('.lut-photo-name') || [])].map((e) => e.textContent.trim());
      return names.includes('DSC09836.JPG');
    }, { timeout: 3000 });
    const tFirst = Date.now() - t0;
    const mid = await page.evaluate(() => {
      const g = document.querySelector('lut-transfer-gallery');
      const rd = g.querySelector('[data-role="reading"]');
      return {
        names: [...g.querySelectorAll('.lut-photo-name')].map((e) => e.textContent.trim()),
        readingVisible: rd && !rd.hidden,
        readingText: rd ? rd.textContent.trim() : '',
        refreshText: g.querySelector('[data-role="refresh"]')?.textContent.trim(),
      };
    });
    check('边读边显示：第一张先出现且读取横幅仍显示', mid.names.length === 1 && mid.names[0] === 'DSC09836.JPG' && mid.readingVisible === true && /已显示 1 张/.test(mid.readingText) && mid.refreshText === '正在读取…', JSON.stringify(mid));

    // 全部读完：3 张，默认最新日期在前，读取横幅消失
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      const names = [...(g?.querySelectorAll('.lut-photo-name') || [])].map((e) => e.textContent.trim());
      const rd = g.querySelector('[data-role="reading"]');
      return names.length === 3 && rd && rd.hidden;
    }, { timeout: 5000 });
    const tAll = Date.now() - t0;
    const fin = await page.evaluate(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return {
        names: [...g.querySelectorAll('.lut-photo-name')].map((e) => e.textContent.trim()),
        dates: [...g.querySelectorAll('[data-role="dateMenu"] option')].map((e) => e.textContent.trim()),
        refreshText: g.querySelector('[data-role="refresh"]')?.textContent.trim(),
      };
    });
    check('渐进读取完成：3 张、最新日期在前、横幅收起', fin.names.join('|') === 'DSC09836.JPG|DSC09837.JPG|DSC09835.JPG' && fin.refreshText === '刷新相册', JSON.stringify(fin));
    check('边读边显示明显快于全部读完', tFirst + 200 < tAll, `first=${tFirst}ms all=${tAll}ms`);

    // 直连缩略图：WebView 原生 <img> 路线命中，mock 原生桥没有收到 TN_/SM_ 请求
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return [...g.querySelectorAll('.lut-photo-card img')].filter((x) => x.classList.contains('is-loaded')).length >= 3;
    }, { timeout: 3000 });
    const directInfo = await page.evaluate(() => {
      const g = document.querySelector('lut-transfer-gallery');
      const imgs = [...g.querySelectorAll('.lut-photo-card img')];
      const bridgeThumbs = (window.__mockLog || []).filter((x) => x.kind === 'http' && /\/TN_|\/SM_/.test(x.url || '')).length;
      return {
        loaded: imgs.filter((x) => x.classList.contains('is-loaded')).length,
        placeholders: g.querySelectorAll('[data-ph]').length,
        bridgeThumbs,
      };
    });
    check('缩略图走 WebView 直连且增量渲染不重复请求', directHits.length === 3 && directInfo.loaded === 3 && directInfo.placeholders === 0 && directInfo.bridgeThumbs === 0, JSON.stringify({ directHits: directHits.length, ...directInfo }));
    check('A 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // ============ B. 扫码 + NFC ============
  {
    const { context, page, errors } = await newPage(browser);
    await openConnect(page);

    // B1: 扫码 W01 → 系统 Wi-Fi → 自动 DLNA 读取
    await page.click('lut-transfer-connect [data-role="qr"]');
    // 扫码后立即进入相册（connectFromPayload 启动 DLNA 时 onDlnaStart 导航；Wi-Fi 确认+等待约 2s）
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return g && g.querySelectorAll('.lut-photo-card').length === 3;
    }, { timeout: 8000 });
    const qrInfo = await page.evaluate(() => {
      const log = window.__mockLog || [];
      const lutLog = (window.LutLog && window.LutLog.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}:${x.detail || ''}`);
      let link = {};
      try { link = JSON.parse(localStorage.getItem('a7clut.cameraLink.v1') || '{}'); } catch (_) {}
      const rawSaved = localStorage.getItem('a7clut.cameraLink.v1') || '';
      return {
        scan: log.filter((x) => x.kind === 'scanQr').length,
        wifi: log.filter((x) => x.kind === 'wifi' || x.kind === 'joinWifi'),
        link,
        rawSaved,
        lutLog,
      };
    });
    check('扫码 W01 解析出 DIRECT-ABC123:ILCE-7C 并优先直连热点', qrInfo.scan === 1 && qrInfo.wifi.length === 1 && qrInfo.wifi[0].ssid === 'DIRECT-ABC123:ILCE-7C' && qrInfo.wifi[0].pwdLen === 8, JSON.stringify({ scan: qrInfo.scan, wifi: qrInfo.wifi }));
    check('扫码连接后自动读取相册，且不保存 Wi-Fi 密码', qrInfo.link.ssid === 'DIRECT-ABC123:ILCE-7C' && !/pass1234|password/.test(qrInfo.rawSaved), qrInfo.rawSaved);
    check('调试日志记录扫码与 Wi-Fi 连接流程', qrInfo.lutLog.some((x) => x.includes('camera-link:qr.scan')) && qrInfo.lutLog.some((x) => x.includes('camera-link:wifi.confirmed')), qrInfo.lutLog.filter((x) => x.includes('camera-link')).join(' ; '));

    // 回连接页并结束会话
    await backToConnect(page);
    await endSession(page);

    // B2: 扫码 CAMERA IP → 写入相机地址并连接
    await page.evaluate(() => { window.__mockState.qrText = 'CAMERA:IP:10.1.2.3;PORT:64321;NAME:ILCE-7C'; });
    const logBefore = await page.evaluate(() => (window.__mockLog || []).length);
    await page.click('lut-transfer-connect [data-role="qr"]');
    await page.waitForFunction((n0) => {
      const log = (window.__mockLog || []).slice(n0);
      const g = document.querySelector('lut-transfer-gallery');
      return log.some((x) => x.kind === 'http' && String(x.url || '').includes('10.1.2.3:64321') && String(x.url || '').includes('DmsDescPush'))
        && g && g.offsetParent !== null && g.querySelectorAll('.lut-photo-card').length === 3
        && g.querySelector('[data-role="reading"]')?.hidden === true;
    }, logBefore, { timeout: 8000 });
    const ipInfo = await page.evaluate(() => {
      let t = {}; try { t = JSON.parse(localStorage.getItem('a7clut.transfer.v1') || '{}'); } catch (_) {}
      let c = {}; try { c = JSON.parse(localStorage.getItem('a7clut.camera') || '{}'); } catch (_) {}
      const info = window.__mockLog.filter((x) => x.kind === 'http' && String(x.url || '').includes('DmsDescPush.xml')).map((x) => x.url);
      return { t, c, info };
    });
    check('扫 CAMERA 二维码写入 DLNA 地址并连接', ipInfo.t.ip === '10.1.2.3' && Number(ipInfo.t.port) === 64321 && ipInfo.info.some((u) => u.includes('10.1.2.3:64321')), JSON.stringify(ipInfo));
    check('扫 CAMERA 二维码同步 7790 相机 IP（端口/口令保留）', ipInfo.c.ip === '10.1.2.3' && Number(ipInfo.c.port) === 7790, JSON.stringify(ipInfo.c));

    // 等待扫码连接流程完全收尾（_runLink 结束）再返回，避免竞态
    await page.waitForFunction(() => {
      const b = document.querySelector('lut-transfer-connect [data-role="qr"]');
      return b && !b.disabled && !/处理中/.test(b.textContent || '');
    }, { timeout: 3000 });
    await page.waitForTimeout(120);
    await backToConnect(page);
    await endSession(page);
    await page.evaluate(() => { localStorage.removeItem('a7clut.transfer.v1'); });

    // B3: NFC + WSC 记录（application/vnd.wfa.wsc）
    const wsc = wscB64('DIRECT-NFC1:ILCE-7C', 'nfcpass1');
    await page.evaluate((payloadB64) => {
      const tag = { records: [{ tnf: 2, type: 'application/vnd.wfa.wsc', payload: payloadB64 }] };
      window.__lutNative.onNfcTag(JSON.stringify(tag));
    }, wsc);
    await page.waitForFunction(() => {
      const g = document.querySelector('lut-transfer-gallery');
      return g && g.querySelectorAll('.lut-photo-card').length === 3;
    }, { timeout: 8000 });
    const nfcInfo = await page.evaluate(() => {
      const wifis = (window.__mockLog || []).filter((x) => x.kind === 'wifi' || x.kind === 'joinWifi');
      const logs = (window.LutLog?.getLogs ? window.LutLog.getLogs() : []).map((x) => `${x.component}:${x.action}`);
      let link = {}; try { link = JSON.parse(localStorage.getItem('a7clut.cameraLink.v1') || '{}'); } catch (_) {}
      return { wifis, logs, link };
    });
    check('NFC WSC 标签解析出 SSID/密码并自动连接 Wi-Fi', nfcInfo.wifis.length >= 1 && nfcInfo.wifis[nfcInfo.wifis.length - 1].ssid === 'DIRECT-NFC1:ILCE-7C' && nfcInfo.wifis[nfcInfo.wifis.length - 1].pwdLen === 8, JSON.stringify(nfcInfo.wifis));
    check('NFC 解析记录写入调试日志', nfcInfo.logs.includes('camera-link:nfc.tag') && nfcInfo.logs.includes('camera-link:nfc.parsed'), nfcInfo.logs.filter((x) => x.includes('camera-link')).join(','));

    // B4: 未知 NFC 标签 → 显示错误并把原始记录写日志
    await backToConnect(page);
    await page.waitForSelector('lut-transfer-connect [data-role="connect"]', { state: 'visible' });
    await page.evaluate(() => {
      const tag = { records: [{ tnf: 4, type: 'application/vnd.sony.cam', payload: 'AQIDBAo=' }] };
      window.__lutNative.onNfcTag(JSON.stringify(tag));
    });
    await page.waitForTimeout(150);
    const unknown = await page.evaluate(() => {
      const err = document.querySelector('lut-transfer-connect [data-role="linkError"]');
      const logs = window.LutLog?.getLogs ? window.LutLog.getLogs() : [];
      return {
        hidden: err?.hidden,
        text: err?.textContent.trim(),
        unparsed: logs.filter((x) => x.action === 'nfc.unparsed'),
      };
    });
    check('未识别的 NFC 标签提示并记录原始十六进制', unknown.hidden === false && /未识别|不可识别|不是可识别/.test(unknown.text || '') && unknown.unparsed.length >= 1 && /010203040a/.test(unknown.unparsed[unknown.unparsed.length - 1].detail || ''), JSON.stringify({ hidden: unknown.hidden, text: unknown.text, unparsed: unknown.unparsed.map((x) => x.detail).join('|') }));

    await page.screenshot({ path: path.join(TEST_DIR, 'ui_v021_connect.png'), fullPage: true });
    check('B 场景无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); try { server.close(); } catch (_) {} process.exit(1); });