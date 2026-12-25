// v0.2.9 UI 回归：设置页「界面修改包（免安卓环境）」状态显示 / 导入 / 清除
// 运行：node test/ui_v029_check.cjs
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

async function newPage(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript({ path: MOCK_INIT });
  await page.addInitScript(() => {
    window.__uiCalls = [];
    window.AndroidLut.uiOverlayStatus = () => JSON.stringify({ files: 2, bytes: 4096 });
    window.AndroidLut.pickUiZip = (id) => {
      window.__uiCalls.push({ kind: 'pickUiZip', id });
      setTimeout(() => window.__lutNative.onUiImported(id, true, 12, ''), 20);
    };
    window.AndroidLut.clearUiOverlay = (id) => {
      window.__uiCalls.push({ kind: 'clearUiOverlay', id });
      setTimeout(() => window.__lutNative.onUiCleared(id, true, ''), 20);
    };
  });
  await page.goto('http://127.0.0.1:8775/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.waitForTimeout(150);
  return { context, page, errors };
}

(async () => {
  await new Promise((r) => server.listen(8775, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: EDGE, headless: true,
    args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
  });

  {
    const { context, page, errors } = await newPage(browser);
    await page.click('#btn-settings');
    await page.waitForSelector('lut-settings [data-role="uiImport"]');
    const initial = await page.evaluate(() => ({
      status: document.querySelector('lut-settings [data-role="uiStatus"]')?.textContent.trim(),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      importText: document.querySelector('lut-settings [data-role="uiImport"]')?.textContent.trim(),
      thanks: document.querySelector('lut-settings .lut-thanks')?.textContent.replace(/\s+/g, ' ').trim(),
    }));
    check('设置页显示界面覆盖状态（2 个文件）', /2 个文件/.test(initial.status || '') && /4 KB/.test(initial.status || ''), initial.status);
    check('设置页有「导入 UI 修改包 (.zip)」按钮且 390px 无横向溢出', initial.importText === '导入 UI 修改包 (.zip)' && initial.overflow <= 0, JSON.stringify({ text: initial.importText, overflow: initial.overflow }));
    check('设置页致谢包含上游开源项目', /edwardvon/.test(initial.thanks || '') && /kalicyh/.test(initial.thanks || '') && /Zephyr73/.test(initial.thanks || ''), initial.thanks);

    await page.click('lut-settings [data-role="uiImport"]');
    await page.waitForFunction(() => /已导入 12 个文件/.test(document.querySelector('lut-settings [data-role="uiNotice"]')?.textContent || ''), { timeout: 5000 });
    const afterImport = await page.evaluate(() => ({
      calls: window.__uiCalls || [],
      notice: document.querySelector('lut-settings [data-role="uiNotice"]')?.textContent.trim(),
    }));
    check('点导入调用原生 pickUiZip 并显示导入成功（12 个文件）', afterImport.calls.some((c) => c.kind === 'pickUiZip') && /12 个文件/.test(afterImport.notice || ''), JSON.stringify(afterImport));
    check('导入流程无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  {
    const { context, page, errors } = await newPage(browser);
    await page.click('#btn-settings');
    await page.waitForSelector('lut-settings [data-role="uiClear"]');
    await page.click('lut-settings [data-role="uiClear"]');
    const armed = await page.evaluate(() => ({
      text: document.querySelector('lut-settings [data-role="uiClear"]')?.textContent.trim(),
      calls: (window.__uiCalls || []).filter((c) => c.kind === 'clearUiOverlay').length,
    }));
    check('清除覆盖需要二次确认（第一次点击只改按钮文案）', /再点一次确认清除/.test(armed.text || '') && armed.calls === 0, JSON.stringify(armed));
    await page.click('lut-settings [data-role="uiClear"]');
    await page.waitForFunction(() => /已清除外部界面覆盖/.test(document.querySelector('lut-settings [data-role="uiNotice"]')?.textContent || ''), { timeout: 5000 });
    const afterClear = await page.evaluate(() => ({
      calls: (window.__uiCalls || []).filter((c) => c.kind === 'clearUiOverlay').length,
      notice: document.querySelector('lut-settings [data-role="uiNotice"]')?.textContent.trim(),
    }));
    check('二次确认后调用原生 clearUiOverlay 并提示重载', afterClear.calls === 1 && /正在重载/.test(afterClear.notice || ''), JSON.stringify(afterClear));
    check('清除流程无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})();