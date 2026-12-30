// v0.3.19 回归：管理模式删除单条曲线，预览界面仍删除整包
// 覆盖：ZVLOOK 移除 entry/CRC/最后一条保护、本地包与内置覆盖、相机 raw 拉取→删除曲线→覆盖上传
// 运行：node test/ui_v045_curve_delete_check.cjs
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
  await new Promise((r) => server.listen(8785, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript({ path: MOCK_INIT });
  await page.goto('http://127.0.0.1:8785/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', { timeout: 15000 });
  await page.waitForTimeout(120);

  // 1) 纯逻辑：移除 entry、长度/count/CRC 正确，最后一条受保护
  const unit = await page.evaluate(async () => {
    const zv = await import('/js/core/zvlook.js');
    const raw = new Uint8Array(await (await fetch('./assets/default-18.bin')).arrayBuffer());
    const before = zv.parseZvlook(raw);
    const beforeNames = before.entries.slice(0, 4).map((e) => e.name);
    const removed = zv.removeZvlookEntry(raw, 1);
    const after = zv.parseZvlook(removed);
    const afterNames = after.entries.slice(0, 4).map((e) => e.name);
    let one = raw;
    for (let c = before.count; c > 1; c -= 1) {
      one = zv.removeZvlookEntry(one, zv.parseZvlook(one).count - 1);
    }
    const oneParsed = zv.parseZvlook(one);
    let lastCode = '';
    let lastMsg = '';
    try { zv.removeZvlookEntry(one, 0); } catch (e) { lastCode = e.code || ''; lastMsg = e.message || ''; }
    return {
      beforeCount: before.count,
      afterCount: after.count,
      afterSize: after.size,
      expectedSize: before.size - before.entrySize,
      beforeNames,
      afterNames,
      slotContinuity: after.entries.every((e, i) => e.slot === i + 1),
      originalUntouched: zv.parseZvlook(raw).count === before.count,
      oneCount: oneParsed.count,
      oneSizeOk: oneParsed.size === 20 + oneParsed.entrySize + 4,
      lastCode,
      lastMsg,
      removedBytes: removed.length,
    };
  });
  check('ZVLOOK 移除单条曲线：count/size/槽位/CRC 全部重算正确',
    unit.beforeCount === 18 && unit.afterCount === 17 && unit.afterSize === unit.expectedSize
      && unit.afterNames.slice(0, 3).join('|') === [unit.beforeNames[0], unit.beforeNames[2], unit.beforeNames[3]].join('|')
      && unit.slotContinuity && unit.originalUntouched && unit.removedBytes === unit.afterSize,
    JSON.stringify(unit));
  check('包内只剩 1 条曲线时拒绝删除并返回 last_look 提示',
    unit.oneCount === 1 && unit.oneSizeOk && unit.lastCode === 'last_look' && /至少保留 1 条曲线/.test(unit.lastMsg),
    JSON.stringify({ oneCount: unit.oneCount, oneSizeOk: unit.oneSizeOk, lastCode: unit.lastCode, lastMsg: unit.lastMsg }));

  // 2) 准备本地包：PackC（18 条，用于单曲线删除）、demo（与相机包同名，用于相机管理）、Solo（仅 1 条）
  await page.evaluate(async () => {
    const packs = await import('/js/core/packs.js');
    const zv = await import('/js/core/zvlook.js');
    const raw = new Uint8Array(await (await fetch('./assets/default-18.bin')).arrayBuffer());
    let one = raw;
    while (zv.parseZvlook(one).count > 1) one = zv.removeZvlookEntry(one, zv.parseZvlook(one).count - 1);
    await packs.importPackBytes('PackC.bin', raw, { overwrite: true });
    await packs.importPackBytes('demo.bin', raw, { overwrite: true });
    await packs.importPackBytes('Solo.bin', one, { overwrite: true });
    const { store } = await import('/js/core/store.js');
    store.selectPack('local:PackC');
  });
  await page.click('.lut-tab[data-tab="lut"]');
  await page.click('[data-page="lut"] [data-open="local"]');
  await page.waitForSelector('lut-local-packs');
  await page.waitForTimeout(100);

  // 3) 本地预览界面：删除整包保留且文案明确是本地包
  const preview = await page.evaluate(() => ({
    activeName: document.querySelector('lut-local-packs .lut-pack.is-active .lut-pack-name')?.textContent.trim(),
    previewPackDeletes: document.querySelectorAll('lut-local-packs .lut-pack.is-active [data-action="delete"]').length,
    previewPackDeleteTitle: document.querySelector('lut-local-packs .lut-pack.is-active [data-action="delete"]')?.title || '',
    lookDeleteOutsideManage: document.querySelectorAll('lut-local-packs [data-action="deleteLook"]').length,
  }));
  check('本地预览界面保留整包删除，且非管理模式不显示曲线删除',
    preview.activeName === 'PackC' && preview.previewPackDeletes === 1
      && preview.previewPackDeleteTitle === '删除整个本地包' && preview.lookDeleteOutsideManage === 0,
    JSON.stringify(preview));
  await page.click('lut-local-packs .lut-pack.is-active [data-action="delete"]');
  await page.waitForSelector('lut-local-packs [data-role="confirm"]:not([hidden])');
  const packConfirm = await page.evaluate(() => document.querySelector('lut-local-packs [data-role="confirmText"]').textContent);
  check('本地预览界面点击删除仍提示删除整包', /再次确认删除本地包「PackC」/.test(packConfirm) && !/曲线/.test(packConfirm), packConfirm);
  await page.click('lut-local-packs [data-role="confirmNo"]');
  await page.waitForTimeout(60);

  // 4) 本地管理模式：关闭左边的「管理」进入管理，只有预览包展开单曲线操作，无整包删除
  const head = await page.evaluate(() => {
    const acts = document.querySelector('lut-local-packs .lut-pack.is-active .lut-look-head-actions');
    return acts ? [...acts.querySelectorAll('button')].map((b) => b.textContent.trim()) : [];
  });
  check('本地预览包标题栏「管理」位于「关闭」左侧', head.length === 2 && head[0] === '管理' && head[1].includes('关闭'), JSON.stringify(head));
  await page.click('lut-local-packs .lut-pack.is-active [data-action="managePack"]');
  await page.waitForSelector('lut-local-packs .lut-look-manage-row');
  const manage = await page.evaluate(() => {
    const active = document.querySelector('lut-local-packs .lut-pack.is-active');
    const others = [...document.querySelectorAll('lut-local-packs .lut-pack:not(.is-active)')];
    return {
      activeRows: active ? active.querySelectorAll('.lut-look-manage-row').length : 0,
      activeLookDeletes: active ? active.querySelectorAll('[data-action="deleteLook"]').length : 0,
      packDeletes: document.querySelectorAll('lut-local-packs [data-action="delete"]').length,
      othersHaveRows: others.some((p) => p.querySelectorAll('.lut-look-manage-row').length > 0),
      headButtons: active ? [...active.querySelectorAll('.lut-look-head-actions button')].map((b) => b.textContent.trim()) : [],
      firstThree: active ? [...active.querySelectorAll('.lut-look-manage-row .lut-look-text b')].slice(0, 3).map((x) => x.textContent.trim()) : [],
    };
  });
  check('本地管理模式只展开预览包，每条曲线有删除按钮，无整包删除',
    manage.activeRows === 18 && manage.activeLookDeletes === 18 && manage.packDeletes === 0
      && !manage.othersHaveRows && manage.headButtons.length === 2 && manage.headButtons[0] === '完成' && manage.headButtons[1].includes('关闭'),
    JSON.stringify(manage));

  // 5) 本地管理：取消后确认删除第 2 条曲线，持久化且其他包不受影响
  await page.click('lut-local-packs .lut-look-manage-row:nth-child(2) [data-action="deleteLook"]');
  await page.waitForSelector('lut-local-packs [data-role="confirm"]:not([hidden])');
  const curveConfirm = await page.evaluate(() => document.querySelector('lut-local-packs [data-role="confirmText"]').textContent);
  check('本地管理删除曲线弹出二次确认并指名曲线',
    /再次确认删除「PackC」里的曲线「PT」/.test(curveConfirm) && /第 2 条/.test(curveConfirm), curveConfirm);
  await page.click('lut-local-packs [data-role="confirmNo"]');
  await page.waitForTimeout(80);
  const cancelState = await page.evaluate(() => document.querySelectorAll('lut-local-packs .lut-look-manage-row').length);
  check('取消删除曲线不改变包内条数', cancelState === 18, String(cancelState));

  await page.click('lut-local-packs .lut-look-manage-row:nth-child(2) [data-action="deleteLook"]');
  await page.waitForSelector('lut-local-packs [data-role="confirm"]:not([hidden])');
  await page.click('lut-local-packs [data-role="confirmYes"]');
  await page.waitForFunction(() => document.querySelectorAll('lut-local-packs .lut-look-manage-row').length === 17, { timeout: 6000 });
  const localAfter = await page.evaluate(async () => {
    const bytes = await import('/js/core/bytes.js');
    const zv = await import('/js/core/zvlook.js');
    const b64 = localStorage.getItem('a7clut.pack.PackC') || '';
    const parsed = zv.parseZvlook(bytes.base64ToBytes(b64));
    const active = document.querySelector('lut-local-packs .lut-pack.is-active');
    const otherDemo = localStorage.getItem('a7clut.pack.demo') || '';
    return {
      names: [...active.querySelectorAll('.lut-look-manage-row .lut-look-text b')].slice(0, 4).map((x) => x.textContent.trim()),
      storedCount: parsed.count,
      storedNames: parsed.entries.slice(0, 4).map((e) => e.name),
      size: parsed.size,
      expectedSize: 20 + 17 * parsed.entrySize + 4,
      demoCount: zv.parseZvlook(bytes.base64ToBytes(otherDemo)).count,
      notice: document.querySelector('lut-local-packs [data-role="notice"]')?.textContent || '',
      stillPackDelete0: document.querySelectorAll('lut-local-packs [data-action="delete"]').length,
    };
  });
  check('本地管理确认后删除该曲线、持久化 17 条并刷新 Look 列表与提示',
    localAfter.storedCount === 17 && localAfter.storedNames[0] === 'ST' && localAfter.storedNames[1] === 'NT'
      && localAfter.names.join('|') === localAfter.storedNames.slice(0, 4).join('|')
      && localAfter.size === localAfter.expectedSize && localAfter.demoCount === 18
      && /已删除「PackC」里的曲线「PT」/.test(localAfter.notice) && /剩余 17 条/.test(localAfter.notice)
      && localAfter.stillPackDelete0 === 0,
    JSON.stringify(localAfter));

  // 6) 仅 1 条曲线的包：管理里的删除按钮禁用，核心函数也拒绝
  await page.evaluate(async () => {
    const { store } = await import('/js/core/store.js');
    store.selectPack('local:Solo');
  });
  await page.waitForTimeout(100);
  const soloManageRows = await page.evaluate(() => document.querySelectorAll('lut-local-packs .lut-look-manage-row').length);
  if (!soloManageRows) {
    await page.click('lut-local-packs .lut-pack.is-active [data-action="managePack"]');
    await page.waitForSelector('lut-local-packs .lut-look-manage-row');
  }
  const solo = await page.evaluate(() => {
    const btn = document.querySelector('lut-local-packs .lut-look-manage-row [data-action="deleteLook"]');
    return {
      rows: document.querySelectorAll('lut-local-packs .lut-look-manage-row').length,
      disabled: !!(btn && btn.disabled),
      title: btn ? btn.title : '',
    };
  });
  const soloCore = await page.evaluate(async () => {
    const packs = await import('/js/core/packs.js');
    try { await packs.removeLookFromPack('local:Solo', 1); return { ok: false }; }
    catch (e) { return { ok: true, code: e.code || '', msg: e.message || '' }; }
  });
  check('仅剩 1 条曲线的包删除按钮禁用且核心逻辑拒绝删除',
    solo.rows === 1 && solo.disabled && soloCore.ok && soloCore.code === 'last_look' && /至少保留 1 条曲线/.test(soloCore.msg),
    JSON.stringify({ solo, soloCore }));

  // 7) 相机预览界面：整包删除仍在，曲线删除不显示
  await page.evaluate(async () => {
    const raw = new Uint8Array(await (await fetch('./assets/default-18.bin')).arrayBuffer());
    let bin = '';
    for (let i = 0; i < raw.length; i += 1) bin += String.fromCharCode(raw[i]);
    window.__mockState.cameraPackBytes.demo = btoa(bin);
    const { store } = await import('/js/core/store.js');
    store.selectPack('local:demo');
  });
  await page.click('[data-page="lut"] [data-back]');
  await page.waitForTimeout(80);
  await page.click('[data-page="lut"] [data-open="camera"]');
  await page.waitForSelector('lut-camera');
  await page.click('lut-camera [data-role="connect"]');
  await page.waitForFunction(() => {
    const c = document.querySelector('lut-camera');
    return c && c.querySelector('[data-role="status"]').textContent.includes('已连接') && c.querySelectorAll('.lut-cam-row').length === 2;
  }, { timeout: 8000 });
  const camPreview = await page.evaluate(() => ({
    pkgDeletes: document.querySelectorAll('lut-camera .lut-cam-row [data-action="delete"]').length,
    lookDeletes: document.querySelectorAll('lut-camera [data-action="deleteLook"]').length,
  }));
  check('相机预览界面保留整包删除，未进管理不显示曲线删除',
    camPreview.pkgDeletes === 2 && camPreview.lookDeletes === 0, JSON.stringify(camPreview));

  // 8) 相机管理模式：只展开预览匹配的 demo 包，其它包收起；快捷显示曲线删除
  await page.click('lut-camera [data-role="manage"]');
  await page.waitForFunction(() => {
    const item = document.querySelector('lut-camera .lut-cam-item.is-managed');
    return item && item.querySelectorAll('.lut-cam-look-row').length === 18;
  }, { timeout: 8000 });
  const camManage = await page.evaluate(() => {
    const managed = document.querySelector('lut-camera .lut-cam-item.is-managed');
    const others = [...document.querySelectorAll('lut-camera .lut-cam-item:not(.is-managed)')];
    return {
      managedName: managed ? managed.querySelector('.lut-cam-name')?.textContent.trim() : '',
      openCount: document.querySelectorAll('lut-camera .lut-cam-item.open').length,
      lookRows: managed ? managed.querySelectorAll('.lut-cam-look-row').length : 0,
      lookDeletes: managed ? managed.querySelectorAll('[data-action="deleteLook"]').length : 0,
      pkgDeletes: document.querySelectorAll('lut-camera .lut-cam-row [data-action="delete"]').length,
      pkgMoves: document.querySelectorAll('lut-camera .lut-cam-row [data-action="moveUp"], lut-camera .lut-cam-row [data-action="moveDown"]').length,
      otherDetailBtns: others.reduce((n, p) => n + p.querySelectorAll('[data-action="detail"]').length, 0),
      otherDeletes: others.reduce((n, p) => n + p.querySelectorAll('[data-action="deleteLook"]').length, 0),
      hint: [...document.querySelectorAll('lut-camera .lut-hint')].map((x) => x.textContent).join(' '),
    };
  });
  check('相机管理模式只展开预览包，显示单曲线删除并隐藏整包删除',
    camManage.managedName === 'demo' && camManage.openCount === 1 && camManage.lookRows === 18
      && camManage.lookDeletes === 18 && camManage.pkgDeletes === 0 && camManage.pkgMoves === 2
      && camManage.otherDetailBtns === 0 && camManage.otherDeletes === 0
      && /单条曲线/.test(camManage.hint),
    JSON.stringify(camManage));

  // 9) 相机管理删除第 2 条曲线：raw 下载 → 移除 entry → PUT overwrite → UI 17 条
  const camBeforeNames = await page.evaluate(() =>
    [...document.querySelectorAll('lut-camera .lut-cam-item.is-managed .lut-cam-look-name')].slice(0, 4).map((x) => x.textContent.trim()));
  await page.click('lut-camera .lut-cam-item.is-managed .lut-cam-look-row:nth-child(2) [data-action="deleteLook"]');
  await page.waitForSelector('lut-camera [data-role="confirm"]:not([hidden])');
  const camConfirm = await page.evaluate(() => document.querySelector('lut-camera [data-role="confirmText"]').textContent);
  check('相机管理删除曲线弹出二次确认并提示写回 SD 卡',
    /再次确认从相机包「demo.bin」删除曲线「PT」/.test(camConfirm) && /第 2 条/.test(camConfirm) && /写回相机 SD 卡/.test(camConfirm),
    camConfirm);
  await page.click('lut-camera [data-role="confirmNo"]');
  await page.waitForTimeout(80);
  const camCancelRows = await page.evaluate(() => document.querySelectorAll('lut-camera .lut-cam-item.is-managed .lut-cam-look-row').length);
  check('取消相机曲线删除不改变条数与上传记录', camCancelRows === 18 && (await page.evaluate(() => window.__mockState.cameraPackPuts.length)) === 0, String(camCancelRows));

  await page.click('lut-camera .lut-cam-item.is-managed .lut-cam-look-row:nth-child(2) [data-action="deleteLook"]');
  await page.waitForSelector('lut-camera [data-role="confirm"]:not([hidden])');
  await page.click('lut-camera [data-role="confirmYes"]');
  await page.waitForFunction(() => window.__mockState.cameraPackPuts.length === 1
    && document.querySelectorAll('lut-camera .lut-cam-item.is-managed .lut-cam-look-row').length === 17, { timeout: 8000 });
  await page.waitForTimeout(120);
  const camAfter = await page.evaluate(async () => {
    const zv = await import('/js/core/zvlook.js');
    const put = window.__mockState.cameraPackPuts[0] || {};
    const raw = Uint8Array.from(atob(put.bodyB64 || ''), (c) => c.charCodeAt(0));
    const parsed = zv.parseZvlook(raw);
    const stored = zv.parseZvlook(Uint8Array.from(atob(window.__mockState.cameraPackBytes.demo || ''), (c) => c.charCodeAt(0)));
    const managed = document.querySelector('lut-camera .lut-cam-item.is-managed');
    return {
      putName: put.name,
      overwrite: put.overwrite,
      putCount: parsed.count,
      putNames: parsed.entries.slice(0, 4).map((e) => e.name),
      storedCount: stored.count,
      uiNames: managed ? [...managed.querySelectorAll('.lut-cam-look-name')].slice(0, 4).map((x) => x.textContent.trim()) : [],
      uiRows: managed ? managed.querySelectorAll('.lut-cam-look-row').length : 0,
      notice: document.querySelector('lut-camera .lut-notice')?.textContent || '',
      pkgDeletes: document.querySelectorAll('lut-camera .lut-cam-row [data-action="delete"]').length,
      lookDeletes: managed ? managed.querySelectorAll('[data-action="deleteLook"]').length : 0,
    };
  });
  check('相机管理确认后删除该曲线、覆盖上传 17 条并刷新详情与提示',
    camAfter.putName === 'demo' && camAfter.overwrite === true && camAfter.putCount === 17 && camAfter.storedCount === 17
      && camAfter.putNames[0] === camBeforeNames[0] && camAfter.putNames[1] === camBeforeNames[2]
      && camAfter.uiNames.join('|') === camAfter.putNames.join('|') && camAfter.uiRows === 17
      && /已删除相机包「demo.bin」第 2 条曲线「PT」/.test(camAfter.notice)
      && /写回 SD 卡/.test(camAfter.notice) && camAfter.pkgDeletes === 0 && camAfter.lookDeletes === 17,
    JSON.stringify({ camBeforeNames, camAfter }));

  // 10) 移动端 390px：曲线管理行（↑ ↓ 删除）不溢出且按钮可见
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(120);
  const mobile = await page.evaluate(() => {
    const row = document.querySelector('lut-camera .lut-cam-item.is-managed .lut-cam-look-row');
    const btns = row ? [...row.querySelectorAll('.lut-cam-ops button')] : [];
    return {
      docOverflow: Math.ceil(document.documentElement.scrollWidth - document.documentElement.clientWidth),
      rowOverflow: row ? Math.ceil(row.scrollWidth - row.clientWidth) : 99,
      btnCount: btns.length,
      visible: btns.length === 3 && btns.every((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.right <= window.innerWidth && r.left >= 0;
      }),
    };
  });
  check('移动端 390px 曲线管理行含 ↑/↓/删除 三按钮且无横向溢出',
    mobile.docOverflow <= 1 && mobile.rowOverflow <= 1 && mobile.btnCount === 3 && mobile.visible,
    JSON.stringify(mobile));

  check('曲线删除场景无 pageerror / console.error',
    errors.filter((e) => !/Failed to load resource|mock: no route/.test(e)).length === 0, errors.join(' | '));
  await page.screenshot({ path: path.join(TEST_DIR, 'ui_v045_curve_delete.png'), fullPage: true });
  await context.close();
  await browser.close();
  server.close();
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); try { server.close(); } catch (_) {} process.exit(1); });
