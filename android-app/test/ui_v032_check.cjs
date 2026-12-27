// v0.3.2/0.3.3 UI 回归：空 SortCriteria（真机兼容）下尾部倒读，保证最新照片先出现
// 运行：node test/ui_v032_check.cjs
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

async function newPage(browser, ignoreSort) {
  const context = await browser.newContext({ viewport: { width: 420, height: 900 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript(({ ignore }) => {
    window.__MOCK_A7C_BIG__ = true;
    if (ignore) window.__MOCK_IGNORE_SORT__ = true;
  }, { ignore: ignoreSort });
  await page.addInitScript({ path: MOCK_INIT });
  await page.goto('http://127.0.0.1:8773/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.waitForTimeout(120);
  return { context, page, errors };
}

async function connectAndFirst(page) {
  await page.click('[data-page="transfer"] [data-open="transfer-connect"]');
  await page.waitForSelector('lut-transfer-connect [data-role="connect"]', { state: 'visible' });
  const t0 = Date.now();
  await page.click('lut-transfer-connect [data-role="connect"]');
  await page.waitForFunction(() => {
    const n = document.querySelector('lut-transfer-gallery .lut-photo-name');
    return n && n.textContent.trim().length > 0;
  }, { timeout: 15000 });
  const first = await page.evaluate(() => ({
    name: document.querySelector('lut-transfer-gallery .lut-photo-name')?.textContent.trim(),
    count: document.querySelectorAll('lut-transfer-gallery .lut-photo-card').length,
    reading: document.querySelector('lut-transfer-gallery [data-role="reading"]')?.hidden,
  }));
  return { first, ms: Date.now() - t0 };
}

async function waitAll(page) {
  await page.waitForFunction(() => {
    const g = document.querySelector('lut-transfer-gallery');
    return g && g.querySelectorAll('.lut-photo-card').length === 63
      && g.querySelector('[data-role="reading"]')?.hidden === true;
  }, { timeout: 15000 });
  return page.evaluate(() => {
    const g = document.querySelector('lut-transfer-gallery');
    return {
      names: [...g.querySelectorAll('.lut-photo-name')].map((e) => e.textContent.trim()),
      dates: [...g.querySelectorAll('[data-role="dateMenu"] option')].map((e) => e.textContent.trim()),
      browse: (window.__mockLog || []).filter((x) => x.kind === 'browse'),
    };
  });
}

(async () => {
  await new Promise((r) => server.listen(8773, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: EDGE, headless: true,
    args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
  });

  // A. 机身默认升序：所有 Browse 必须保持空 SortCriteria（真机兼容），靠尾部倒读让最新先出现
  {
    const { context, page, errors } = await newPage(browser, false);
    const { first } = await connectAndFirst(page);
    check('A 首条即最新（DSC10060.JPG）', first.name === 'DSC10060.JPG' && first.count >= 1, JSON.stringify(first));
    const info = await waitAll(page);
    const sorts = [...new Set((info.browse || []).map((x) => x.sort))];
    check('A 所有 Browse 请求都保持空 SortCriteria（A7C 真机兼容）',
      sorts.length === 1 && sorts[0] === '', JSON.stringify(sorts));
    const firstDateReq = (info.browse || []).find((x) => x.cid !== 'PushRoot');
    check('A 首页日期目录旧→新返回时，仍先读最新日期 2026-12-21',
      firstDateReq && firstDateReq.cid === '2026-12-21', JSON.stringify(info.browse.slice(0, 4)));
    const aDateReqs = info.browse.filter((x) => x.cid === '2026-12-21').map((x) => x.start);
    check('A 升序机身从 TotalMatches 尾部（start=10）先读，而不是 start=50',
      aDateReqs.includes(10) && aDateReqs.indexOf(10) > aDateReqs.indexOf(0) && !aDateReqs.includes(50),
      JSON.stringify(aDateReqs));
    check('A 全部 63 张读取完成且最新编号在前',
      info.names.length === 63 && info.names[0] === 'DSC10060.JPG' && info.names[49] === 'DSC10011.JPG' && info.names[50] === 'DSC10010.JPG',
      `${info.names.length} · ${info.names.slice(0, 3).join(',')}`);
    check('A 日期菜单最新日期在前且带数量',
      info.dates.join(' | ') === '全部日期（63 张） | 2026-12-21（60 张） | 2026-12-19（3 张）', info.dates.join(' | '));
    check('A 无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // B. 强制忽略排序、始终升序且单页最多 50 条：同样保持空 SortCriteria，从尾部倒读保证首条最新
  {
    const { context, page, errors } = await newPage(browser, true);
    const { first } = await connectAndFirst(page);
    check('B 忽略排序时首条仍是最新（尾部倒读兜底）', first.name === 'DSC10060.JPG' && first.count >= 1, JSON.stringify(first));
    const info = await waitAll(page);
    const dateReqs = info.browse.filter((x) => x.cid === '2026-12-21').map((x) => x.start);
    check('B 检测升序后从 TotalMatches 尾部（start=10）先读，而不是 start=50',
      dateReqs.includes(10) && dateReqs.indexOf(10) > dateReqs.indexOf(0) && !dateReqs.includes(50),
      JSON.stringify(dateReqs));
    check('B 尾部倒读 + 首页最旧 50 条合并后全部 63 张、无重复',
      info.names.length === 63 && new Set(info.names).size === 63 && info.names[0] === 'DSC10060.JPG' && info.names[62] === 'DSC9901.JPG',
      `${info.names.length} · first=${info.names[0]} last=${info.names[62]}`);
    check('B 无 pageerror / console.error', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });