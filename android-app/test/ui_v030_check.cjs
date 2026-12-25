// v0.3.0 静态回归：蓝牙唤醒清理 / 5GHz 频段优先 / 监看源 flags=1 无损格式 / 版本号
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

  check('SonyBleWake.java 已删除且 Java 不再引用 BLE 桥', !fs.existsSync(path.join(javaDir, 'SonyBleWake.java')) && !/SonyBleWake|bleWake|pendingBle|onBleWake|onBleLog/.test(main), '');
  check('Manifest 已移除蓝牙与精确定位权限，保留 Wi-Fi 连接权限',
    !/BLUETOOTH|ACCESS_FINE_LOCATION|bluetooth_le/.test(manifest)
    && /CHANGE_NETWORK_STATE/.test(manifest) && /NEARBY_WIFI_DEVICES/.test(manifest), '');
  check('连接页与前端桥已移除蓝牙按钮/唤醒流程',
    !/data-role="ble"/.test(connectJs) && !/bleWakeAndConnect|bleWake|onBle|ble-log/.test(connectJs + cameraLinkJs + bridgeJs),
    '');
  check('连接页提示优先使用 5GHz 频段',
    /5GHz/.test(connectJs) && /优先 5GHz/.test(cameraLinkJs), '');
  check('原生层实现 5GHz 优先（API 34 首选频率 / API 31 仅 5GHz 回退）',
    /setPreferredChannelsFrequenciesMhz/.test(main) && /setBand\(ScanResult\.WIFI_BAND_5_GHZ\)/.test(main)
    && /requestCameraWifi\(id, s, pwd, false\)/.test(main) && /is5GHzBandSupported/.test(main),
    '');
  check('原生层记录连接频段并拼接到返回消息',
    /currentWifiFrequency/.test(main) && /bandLabel/.test(main) && /" · " \+ band/.test(main), '');
  check('版本号统一为 0.3.0 / versionCode 12',
    /versionCode="12"/.test(manifest) && /versionName="0\.3\.0"/.test(manifest)
    && /id="app-version">v0\.3\.0</.test(html) && /version:\s*'0\.3\.0'/.test(config)
    && /VersionName = '0\.3\.0'/.test(build) && /VersionCode = 12/.test(build), '');
  check('构建脚本启用 d8 --release，并将 assets 以 zip level 9 压缩',
    /d8 --release/.test(build) && /compresslevel=9/.test(build) && !/-A \$assets/.test(build), '');

  // 监看源：flags=1 字节平面格式（无损）
  const magic = Buffer.from('ZVCRAW01');
  const header = (buf) => ({ w: buf.readUInt32LE(8), h: buf.readUInt32LE(12), flags: buf.readUInt32LE(16) });
  for (const rel of ['app/src/main/assets/www/assets/monitor.raw', 'app/src/main/assets/www/assets/monitor_4k.raw']) {
    const b = fs.readFileSync(path.join(ROOT, rel));
    const h = header(b);
    const ok = b.subarray(0, 8).equals(magic) && h.flags === 1 && b.length === 20 + h.w * h.h * 3 * 2;
    check(`内置监看源 ${path.basename(rel)} 使用 flags=1 字节平面格式且大小正确`, ok, JSON.stringify(h));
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