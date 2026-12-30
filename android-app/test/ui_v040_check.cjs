// v0.3.12 UI 回归：在线库实时 8 包+作者、本地/相机 LUT 管理排序与二次确认删除
// 运行：node test/ui_v040_check.cjs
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

async function readyPage(browser, port, withMock) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  if (withMock) await page.addInitScript({ path: MOCK_INIT });
  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.waitForTimeout(150);
  return { context, page, errors };
}

(async () => {
  await new Promise((r) => server.listen(8775, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });

  // A. 在线滤镜库：实时目录应显示 8 个包与作者
  {
    const { context, page, errors } = await readyPage(browser, 8775, false);
    await page.click('.lut-tab[data-tab="lut"]');
    await page.click('[data-page="lut"] [data-open="library"]');
    await page.waitForSelector('lut-library [data-role="load"]', { state: 'visible' });
    await page.click('lut-library [data-role="load"]');
    await page.waitForFunction(() => {
      const l = document.querySelector('lut-library');
      if (!l) return false;
      const err = l.querySelector('.lut-notice.bad');
      return err || l.querySelectorAll('.lut-lib-item').length >= 8;
    }, { timeout: 30000 });
    const info = await page.evaluate(() => {
      const l = document.querySelector('lut-library');
      return {
        count: l.querySelectorAll('.lut-lib-item').length,
        bad: l.querySelector('.lut-notice.bad')?.textContent || '',
        items: [...l.querySelectorAll('.lut-lib-item')].map((x) => ({
          title: x.querySelector('.lut-lib-title')?.textContent.trim() || '',
          meta: x.querySelector('.lut-lib-meta')?.textContent.replace(/\s+/g, ' ').trim() || '',
        })),
      };
    });
    check('在线滤镜库实时读取到全部 8 个包', info.count === 8 && !info.bad, info.bad || JSON.stringify(info.items.map((x) => x.title)));
    check('在线滤镜库显示作者（Evan / 郑星星儿）',
      info.items.some((x) => /VSCO1/.test(x.meta) && /作者 Evan/.test(x.meta))
      && info.items.some((x) => /作者 小红书：郑星星儿/.test(x.meta)),
      JSON.stringify(info.items.slice(0, 2).concat(info.items.slice(5))));
    await page.screenshot({ path: path.join(TEST_DIR, 'ui_v040_online.png'), fullPage: true });
    check('在线库场景无 pageerror / console.error', errors.filter((e) => !/Failed to load resource/.test(e)).length === 0, errors.join(' | '));
    await context.close();
  }

  // B/C. 本地与相机 LUT 管理
  {
    const { context, page, errors } = await readyPage(browser, 8775, true);
    // 创建两个本地包
    await page.evaluate(async () => {
      const packs = await import('/js/core/packs.js');
      const bytes = new Uint8Array(await (await fetch('./assets/default-18.bin')).arrayBuffer());
      await packs.importPackBytes('PackA.bin', bytes, { overwrite: true });
      await packs.importPackBytes('PackB.bin', bytes, { overwrite: true });
    });
    await page.click('.lut-tab[data-tab="lut"]');
    await page.click('[data-page="lut"] [data-open="local"]');
    await page.waitForSelector('lut-local-packs');
    let info = await page.evaluate(() => ({
      rows: [...document.querySelectorAll('lut-local-packs .lut-pack-row')].map((r) => r.querySelector('.lut-pack-name')?.textContent.trim()),
      manage: document.querySelector('lut-local-packs [data-role="manage"]')?.textContent.trim(),
    }));
    check('本地滤镜包页存在管理入口', info.manage === '管理' && info.rows.length >= 3, JSON.stringify(info));
    await page.click('lut-local-packs [data-role="manage"]');
    info = await page.evaluate(() => ({
      btn: document.querySelector('lut-local-packs [data-role="manage"]')?.textContent.trim(),
      rows: [...document.querySelectorAll('lut-local-packs .lut-pack-row')].map((r) => r.querySelector('.lut-pack-name')?.textContent.trim()),
      lookUps: document.querySelectorAll('lut-local-packs [data-action="lookUp"]').length,
      lookDowns: document.querySelectorAll('lut-local-packs [data-action="lookDown"]').length,
      packMoves: document.querySelectorAll('lut-local-packs [data-action="moveUp"], lut-local-packs [data-action="moveDown"]').length,
      packDeleteBtns: document.querySelectorAll('lut-local-packs [data-action="delete"]').length,
      lookDeleteBtns: document.querySelectorAll('lut-local-packs [data-action="deleteLook"]').length,
      packNames: [...document.querySelectorAll('lut-local-packs .lut-pack')].map((p) => ({
        pack: p.querySelector('.lut-pack-name')?.textContent.trim(),
        looks: [...p.querySelectorAll('.lut-look-manage-row .lut-look-text b')].map((x) => x.textContent.trim()).slice(0, 3),
      })),
    }));
    check('本地包管理模式显示包内 Look 上移/下移/删除曲线，不再有包级上下移或整包删除',
      info.btn === '完成' && info.lookUps > 0 && info.lookUps === info.lookDowns && info.packMoves === 0
        && info.lookDeleteBtns === info.lookUps && info.packDeleteBtns === 0,
      JSON.stringify({ btn: info.btn, lookUps: info.lookUps, packMoves: info.packMoves, lookDeleteBtns: info.lookDeleteBtns, packDeleteBtns: info.packDeleteBtns }));
    const packBIdx = info.packNames.findIndex((p) => p.pack.includes('PackB'));
    const beforeLooks = info.packNames[packBIdx].looks.slice();
    await page.click(`lut-local-packs .lut-pack:nth-child(${packBIdx + 1}) .lut-look-manage-row:first-child [data-action="lookDown"]`);
    await page.waitForTimeout(140);
    info = await page.evaluate(() => ({
      looks: [...document.querySelectorAll('lut-local-packs .lut-pack')].map((p) => ({
        pack: p.querySelector('.lut-pack-name')?.textContent.trim(),
        looks: [...p.querySelectorAll('.lut-look-manage-row .lut-look-text b')].map((x) => x.textContent.trim()).slice(0, 3),
      })),
    }));
    const afterLooks = info.looks.find((p) => p.pack.includes('PackB')).looks;
    check('本地包内 Look 下移会交换相邻曲线并持久化',
      afterLooks[0] === beforeLooks[1] && afterLooks[1] === beforeLooks[0], JSON.stringify({ beforeLooks, afterLooks }));
    const afterPackNames = info.looks.map((p) => p.pack);
    // 预览界面（非管理模式）删除整包：二次确认，取消后再确认
    await page.click('lut-local-packs [data-role="manage"]');
    const rowB = afterPackNames.findIndex((x) => x.includes('PackB')) + 1;
    await page.click(`lut-local-packs .lut-pack:nth-child(${rowB}) [data-action="delete"]`);
    await page.waitForSelector('lut-local-packs [data-role="confirm"]:not([hidden])');
    info = await page.evaluate(() => ({
      text: document.querySelector('lut-local-packs [data-role="confirmText"]').textContent,
      rows: document.querySelectorAll('lut-local-packs .lut-pack-row').length,
    }));
    check('本地包删除弹出二次确认', /再次确认删除本地包/.test(info.text) && info.rows >= 3, info.text);
    await page.click('lut-local-packs [data-role="confirmNo"]');
    await page.waitForTimeout(60);
    check('取消删除本地包不改变列表', await page.evaluate((n) => document.querySelectorAll('lut-local-packs .lut-pack-row').length === n && document.querySelector('lut-local-packs').textContent.includes('PackB'), info.rows));
    await page.click(`lut-local-packs .lut-pack:nth-child(${rowB}) [data-action="delete"]`);
    await page.waitForSelector('lut-local-packs [data-role="confirm"]:not([hidden])');
    await page.click('lut-local-packs [data-role="confirmYes"]');
    await page.waitForFunction(() => ![...document.querySelectorAll('lut-local-packs .lut-pack-name')].some((x) => x.textContent.includes('PackB')), { timeout: 5000 });
    check('确认二次确认后本地包被删除', await page.evaluate(() => !JSON.parse(localStorage.getItem('a7clut.packOrder.v1') || '[]').some((x) => x.includes('PackB'))));

    // 相机 LUT 管理
    await page.click('[data-page="lut"] [data-back]');
    await page.waitForTimeout(80);
    await page.click('[data-page="lut"] [data-open="camera"]');
    await page.waitForSelector('lut-camera');
    await page.click('lut-camera [data-role="connect"]');
    await page.waitForFunction(() => {
      const c = document.querySelector('lut-camera');
      return c && c.querySelector('[data-role="status"]').textContent.includes('已连接') && c.querySelectorAll('.lut-cam-row').length === 2;
    }, { timeout: 8000 });
    await page.click('lut-camera [data-role="manage"]');
    info = await page.evaluate(() => ({
      btn: document.querySelector('lut-camera [data-role="manage"]')?.textContent.trim(),
      rows: [...document.querySelectorAll('lut-camera .lut-cam-row')].map((r) => r.querySelector('.lut-cam-name')?.textContent.trim()),
      moves: document.querySelectorAll('lut-camera [data-action="moveUp"], lut-camera [data-action="moveDown"]').length,
      managedItems: document.querySelectorAll('lut-camera .lut-cam-item.is-managed').length,
      pkgDeleteBtns: document.querySelectorAll('lut-camera [data-action="delete"]').length,
      hint: document.querySelector('lut-camera').textContent.includes('排序会同步到相机（LookPicker 按此顺序显示）'),
    }));
    check('相机 LUT 管理模式只展开预览包、显示排序与说明',
      info.btn === '完成' && info.moves === 2 && info.managedItems === 1 && info.pkgDeleteBtns === 0 && info.hint,
      JSON.stringify(info));
    const managedIdx = await page.evaluate(() => [...document.querySelectorAll('lut-camera .lut-cam-item')].findIndex((x) => x.classList.contains('is-managed')) + 1);
    await page.click(`lut-camera .lut-cam-item:nth-child(${managedIdx}) [data-action="moveUp"]`);
    await page.waitForFunction(() => JSON.stringify(window.__mockState.cameraOrder) === JSON.stringify(['film', 'demo']), { timeout: 3000 });
    info = await page.evaluate(() => ({
      rows: [...document.querySelectorAll('lut-camera .lut-cam-row')].map((r) => r.querySelector('.lut-cam-name')?.textContent.trim()),
      saved: JSON.parse(localStorage.getItem('a7clut.cameraPackOrder.v1') || '[]'),
      cameraOrder: window.__mockState.cameraOrder,
    }));
    check('相机 LUT 可调整顺序并同步到相机', info.rows[0] === 'film' && info.rows[1] === 'demo' && info.saved[0] === 'film' && info.cameraOrder[0] === 'film', JSON.stringify(info));
    await page.click('lut-camera [data-role="manage"]');
    await page.waitForTimeout(80);
    await page.click('lut-camera .lut-cam-row [data-action="delete"]');
    await page.waitForSelector('lut-camera [data-role="confirm"]:not([hidden])');
    info = await page.evaluate(() => document.querySelector('lut-camera [data-role="confirmText"]').textContent);
    check('相机预览界面整包删除弹出二次确认', /再次确认从相机 SD 卡删除整包/.test(info), info);
    await page.click('lut-camera [data-role="confirmNo"]');
    check('相机 LUT 场景无 pageerror / console.error', errors.filter((e) => !/Failed to load resource|mock: no route/.test(e)).length === 0, errors.join(' | '));
    await page.screenshot({ path: path.join(TEST_DIR, 'ui_v040_manage.png'), fullPage: true });
    await context.close();
  }

  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); try { server.close(); } catch (_) {} process.exit(1); });
