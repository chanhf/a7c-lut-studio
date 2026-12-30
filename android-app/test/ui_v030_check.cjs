// v0.3.12 静态回归：蓝牙唤醒恢复 / 5GHz 频段优先 / 监看源 flags=1 无损格式 / 版本号
// 运行：node test/ui_v030_check.cjs
const fs = require('fs');
const path = require('path');

const ROOT = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App';
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

(async () => {
  const javaDir = path.join(ROOT, 'app/src/main/java/com/chanhf/a7clut');
  const main = read('app/src/main/java/com/chanhf/a7clut/MainActivity.java');
  const manifest = read('app/src/main/AndroidManifest.xml');
  const connectJs = read('app/src/main/assets/www/js/components/lut-transfer-connect.js');
  const cameraLinkJs = read('app/src/main/assets/www/js/core/camera_link.js');
  const bridgeJs = read('app/src/main/assets/www/js/core/bridge.js');
  const html = read('app/src/main/assets/www/index.html');
  const config = read('app/src/main/assets/www/js/config.js');
  const build = read('tools/build_apk.ps1');
  const previewJs = read('app/src/main/assets/www/js/components/lut-preview.js');
  const appJs = read('app/src/main/assets/www/js/app.js');
  const settingsJs = read('app/src/main/assets/www/js/components/lut-settings.js');
  const tokensCss = read('app/src/main/assets/www/css/tokens.css');
  const layoutCss = read('app/src/main/assets/www/css/layout.css');
  const componentsCss = read('app/src/main/assets/www/css/components.css');
  const baseCss = read('app/src/main/assets/www/css/base.css');
  const allCss = tokensCss + layoutCss + componentsCss + baseCss;
  check('页面主题色统一为图标红色（无残留金色/青色主题令牌）',
    /--lut-accent:\s*#e31837;/.test(tokensCss) && /--lut-accent-strong:\s*#ff5a70;/.test(tokensCss)
    && !/243,\s*181,\s*68|f3b544|ffca66|d99a2b|4cc9c0|76,\s*201,\s*192|#fff6e0/.test(allCss), '');
  check('设置页隐藏全局顶栏与 tab 栏',
    /shell\.classList\.toggle\('is-settings'/.test(appJs)
    && /\.lut-shell\.is-settings \.lut-top[\s\S]*?\.lut-shell\.is-settings \.lut-tabs\s*\{[\s\S]*?display:\s*none;/.test(layoutCss), '');
  check('设置页已移除界面修改包卡片及前端入口',
    !/界面修改包|data-role="uiImport"|data-role="uiClear"|uiOverlayStatus|pickUiZip|clearUiOverlay/.test(settingsJs), '');
  check('设置页致谢恢复为最初单段文案',
    /王总、郑星星儿、cmsang，以及 a7c 交流群开发者们，感谢他们夜以继日的开发和测试。/.test(settingsJs)
    && !/上游开源致谢|edwardvon|kalicyh|Zephyr73|nolan2628/.test(settingsJs), '');
  check('滤镜预览支持点击图片全屏放大、2× 切换与退出',
    /is-zoom-open/.test(previewJs) && /is-magnified/.test(previewJs) && /_openZoom\(/.test(previewJs)
    && /_toggleZoomMagnify\(/.test(previewJs) && /_closeZoom\(/.test(previewJs)
    && /\.lut-stage\.is-zoom-open\s*\{/.test(componentsCss), '');
  check('原图对比状态纳入渲染缓存键，点击后立即重绘', /compare \? 'c' : 'v'/.test(previewJs), '');
  const storeJs = read('app/src/main/assets/www/js/core/store.js');
  check('强度滑块修复：input/change 都读取滑块、WebGL 立即重绘、自动退出对比与上下文恢复',
    /_onStrengthFromSlider\(false\)/.test(previewJs) && /_onStrengthFromSlider\(true\)/.test(previewJs)
    && /if \(this\._mode === 'linear_gl'\) \{\s*this\._renderNow\(false\);\s*return;\s*\}/.test(previewJs)
    && /webglcontextlost/.test(previewJs) && /webglcontextrestored/.test(previewJs)
    && /this\.compare = false;/.test(storeJs) && /if \(this\.compare\) patch\.compare = false;/.test(storeJs)
    && /touch-action:\s*pan-y/.test(baseCss), '');
  check('顶栏品牌仅保留「索创」，已移除传图/LUT 管理/作者副标题',
    !/A7C 传图 · LUT 管理 · 作者 Evan/.test(html) && !/\.lut-brand p\s*\{/.test(read('app/src/main/assets/www/css/layout.css'))
    && /<span class="lut-brand-mark">索创<\/span>\s*<h1>索创<\/h1>/.test(html), '');
  const icon = fs.readFileSync(path.join(ROOT, 'app/src/main/res/mipmap-xxxhdpi/ic_launcher.png'));
  check('应用图标已换为红色「索创」图标（192×192 PNG）',
    icon.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    && icon.readUInt32BE(16) === 192 && icon.readUInt32BE(20) === 192 && icon.length > 2000,
    `bytes=${icon.length}`);

  check('v0.3.12 已恢复蓝牙唤醒：SonyBleWake 存在且 Java 桥接 BLE 回调',
    fs.existsSync(path.join(javaDir, 'SonyBleWake.java'))
    && /SonyBleWake/.test(main) && /bleWake/.test(main) && /pendingBleId/.test(main)
    && /onBleWake/.test(main) && /onBleLog/.test(main), '');
  check('Manifest 已恢复蓝牙与精确定位权限，保留 Wi-Fi 连接权限',
    /BLUETOOTH_SCAN/.test(manifest) && /BLUETOOTH_CONNECT/.test(manifest)
    && /ACCESS_FINE_LOCATION/.test(manifest) && /bluetooth_le/.test(manifest)
    && /CHANGE_NETWORK_STATE/.test(manifest) && /NEARBY_WIFI_DEVICES/.test(manifest), '');
  check('连接页与前端桥已恢复蓝牙按钮/唤醒流程',
    /data-role="ble"/.test(connectJs) && /bleWakeAndConnect/.test(connectJs)
    && /bleWake/.test(cameraLinkJs) && /onBleWake/.test(bridgeJs) && /onBleLog/.test(bridgeJs)
    && /ble-log/.test(connectJs), '');
  check('连接页提示优先使用 5GHz 频段',
    /5GHz/.test(connectJs) && /优先 5GHz/.test(cameraLinkJs), '');
  const libraryJs = read('app/src/main/assets/www/js/core/library.js');
  check('内置默认在线滤镜库改为 zvlook-curves@main/packs 目录，并自动迁移旧默认地址',
    /defaultLibraryUrl:\s*'https:\/\/cdn\.jsdelivr\.net\/gh\/chanhf\/zvlook-curves@main\/packs\/'/.test(config)
    && /legacyLibraryUrls/.test(config) && /legacyUrls\.includes\(storedLibraryUrl\)/.test(storeJs)
    && /manifestFromJsdelivrFlat/.test(libraryJs) && /data\.jsdelivr\.com\/v1\/package\/gh/.test(libraryJs), '');
  check('连接页蓝牙提示文案已精简（不超过 45 字，避免提示框过高）',
    (() => {
      const m = connectJs.match(/<span class="lut-hint">([^<]+)<\/span>/);
      const t = m ? m[1].trim() : '';
      return t.length > 0 && t.length <= 45 && /蓝牙/.test(t) && /5GHz/.test(t) && /NFC/.test(t);
    })(), '');
  check('原生层实现 5GHz 优先（API 34 首选频率 / API 31 仅 5GHz 回退）',
    /setPreferredChannelsFrequenciesMhz/.test(main) && /setBand\(ScanResult\.WIFI_BAND_5_GHZ\)/.test(main)
    && /requestCameraWifi\(id, s, pwd, false\)/.test(main) && /is5GHzBandSupported/.test(main),
    '');
  check('原生层记录连接频段并拼接到返回消息',
    /currentWifiFrequency/.test(main) && /bandLabel/.test(main) && /" · " \+ band/.test(main), '');
  check('版本号统一为 0.3.20 / versionCode 32',
    /versionCode="32"/.test(manifest) && /versionName="0\.3\.20"/.test(manifest)
    && /id="app-version">v0\.3\.20</.test(html) && /version:\s*'0\.3\.20'/.test(config)
    && /VersionName = '0\.3\.20'/.test(build) && /VersionCode = 32/.test(build), '');
  const dlnaJs = fs.readFileSync(path.join(ROOT, 'app/src/main/assets/www/js/core/dlna.js'), 'utf8');
  check('DLNA 走机身原厂协议：X_GetPushRoot + ContentDirectory Browse，不再调用 X_GetContentList',
    /XPushList:1#X_GetPushRoot/.test(dlnaJs) && /contentDirectoryBrowse\(/.test(dlnaJs)
    && !/XPushList:1#X_GetContentList/.test(dlnaJs) && !/xGetContentList\(/.test(dlnaJs), '');
  check('Browse 默认空 SortCriteria（A7C 真机兼容），按编号趋势从尾部倒读最新',
    /<SortCriteria>\$\{escapeXml\(sort\)\}<\/SortCriteria>/.test(dlnaJs)
    && /browseSort:\s*''/.test(config)
    && /rawItemsLookAscending/.test(dlnaJs) && /mode=tail-first/.test(dlnaJs)
    && /browse\.sort\.fallback/.test(dlnaJs)
    && /tailStart\s*=\s*Math\.max\(0, total - actual\)/.test(dlnaJs), '');
  const galleryJs = fs.readFileSync(path.join(ROOT, 'app/src/main/assets/www/js/components/lut-transfer-gallery.js'), 'utf8');
  const compCss = fs.readFileSync(path.join(ROOT, 'app/src/main/assets/www/css/components.css'), 'utf8');
  check('相机相册有日期二级菜单与正序/倒序切换',
    /data-role="dateMenu"/.test(galleryJs) && /data-role="sortSeg"/.test(galleryJs)
    && /data-sort="asc"/.test(galleryJs) && /data-sort="desc"/.test(galleryJs)
    && /\.lut-gallery-datebar/.test(compCss), '');
  check('相机相册支持点击放大预览：LRG/SM 大图、2×、上下张，勾选独立',
    /data-act="preview"/.test(galleryJs) && /data-act="toggle"/.test(galleryJs)
    && /class="lut-pick"/.test(galleryJs) && /fetchPreviewImage/.test(galleryJs)
    && /previewUrl/.test(dlnaJs) && /function fetchPreviewImage/.test(dlnaJs)
    && /\.lut-viewer-stage\.is-magnified/.test(compCss), '');
  check('相机相册支持 JPG/RAW 独占格式筛选，并与日期/预览/全选联动',
    /data-role="kindSeg"/.test(galleryJs) && /data-kind="all"/.test(galleryJs)
    && /data-kind="jpg"/.test(galleryJs) && /data-kind="raw"/.test(galleryJs)
    && /kind:\s*'all'/.test(dlnaJs) && /matchesKind\(/.test(dlnaJs)
    && /hasRawEntry/.test(dlnaJs) && /hasJpgEntry/.test(dlnaJs)
    && /rawName/.test(dlnaJs) && /data-format-mode/.test(galleryJs)
    && /function matchesKind\(it, kind\)[\s\S]*?return typeof it\.hasRawEntry === 'boolean' \? it\.hasRawEntry : false;/.test(dlnaJs)
    && !/anyListedRaw/.test(dlnaJs)
    && /cardActionsHtml\(/.test(galleryJs) && /displayName\(/.test(galleryJs)
    && /\.lut-gallery-kindrow/.test(compCss), '');
  check('日期目录从根 Browse 返回即发布并增量同步，边读边列出全部日期与张数',
    !/dateMenu\.innerHTML\s*=/.test(galleryJs) && /_syncDateOptions\(/.test(galleryJs)
    && /knownDates/.test(dlnaJs) && /onDates/.test(dlnaJs) && /dates\.known/.test(dlnaJs)
    && /childCount/.test(dlnaJs) && /dateCounts/.test(galleryJs + dlnaJs)
    && /读取中…/.test(galleryJs), '');
  check('选日期后只读该日期，未读日期由目录 childCount 直接显示张数',
    /activeDateReader/.test(dlnaJs) && /onDateChange\(\)/.test(dlnaJs)
    && /date\.start/.test(dlnaJs) && /date\.abort/.test(dlnaJs) && /date\.read\.start/.test(dlnaJs)
    && /function walkDate\b|const walkDate\s*=/.test(dlnaJs) && /isAllowed\(/.test(dlnaJs)
    && /doneDates/.test(dlnaJs) && /doneDates/.test(galleryJs) && /readingTarget/.test(galleryJs), '');
  check('构建脚本启用 d8 --release，并将 assets 以 zip level 9 压缩',
    /d8 --release/.test(build) && /compresslevel=9/.test(build) && !/-A \$assets/.test(build), '');

  // 监看源：flags=1 字节平面格式（无损）
  const magic = Buffer.from('ZVCRAW01');
  const header = (buf) => ({ w: buf.readUInt32LE(8), h: buf.readUInt32LE(12), flags: buf.readUInt32LE(16) });
  for (const rel of ['app/src/main/assets/www/assets/monitor.raw', 'app/src/main/assets/www/assets/monitor_2k.raw']) {
    const b = fs.readFileSync(path.join(ROOT, rel));
    const h = header(b);
    const ok = b.subarray(0, 8).equals(magic) && h.flags === 1 && b.length === 20 + h.w * h.h * 3 * 2;
    check(`内置监看源 ${path.basename(rel)} 使用 flags=1 字节平面格式且大小正确`, ok, JSON.stringify(h));
    if (rel.endsWith('monitor_2k.raw')) {
      check('内置 2K 监看源为 2560×1440、16 位（保留精度）', h.w === 2560 && h.h === 1440 && h.flags === 1, `${h.w}×${h.h} flags=${h.flags} bytes=${b.length}`);
    }
  }

  const { parseMonitorRaw } = await import('file:///' + path.join(ROOT, 'app/src/main/assets/www/js/core/monitor.js').replace(/\\/g, '/'));
  // 合成 2x1 图像：样本 [-100, 0, 16383, 500, -2000, 32000]，分别用 flags=0 / flags=1 编码后解码应一致
  const samples = [-100, 0, 16383, 500, -2000, 32000];
  const body0 = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) => body0.writeInt16LE(v, i * 2));
  const hdr0 = Buffer.alloc(20); magic.copy(hdr0, 0); hdr0.writeUInt32LE(2, 8); hdr0.writeUInt32LE(1, 12); hdr0.writeUInt32LE(0, 16);
  const hdr1 = Buffer.from(hdr0); hdr1.writeUInt32LE(1, 16);
  const hi = Buffer.alloc(samples.length), lo = Buffer.alloc(samples.length);
  samples.forEach((_, i) => { lo[i] = body0[i * 2]; hi[i] = body0[i * 2 + 1]; });
  const body1 = Buffer.concat([hi, lo]);
  const parse = (buf) => {
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    return Array.from(parseMonitorRaw(ab).linear);
  };
  const a0 = parse(Buffer.concat([hdr0, body0]));
  const a1 = parse(Buffer.concat([hdr1, body1]));
  check('flags=1 解码与 flags=0 结果完全一致（含负数样本）', a0.length === 6 && a0.every((v, i) => Math.abs(v - a1[i]) < 1e-7), `${a0.map((v) => v.toFixed(4))} vs ${a1.map((v) => v.toFixed(4))}`);

  const passed = results.filter((r) => r.ok).length;
  console.log(`\n==== ${passed}/${results.length} passed ====`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });