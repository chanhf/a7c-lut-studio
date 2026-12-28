// 扫码 / NFC 连接相机的流程编排（JS 层）
import { scanQr, wifiConnect, wifiJoin, bleWake } from './bridge.js';
import { parseCameraPayload, parseNfcRecords } from './camera_payload.js';
import { connectCamera, saveTransferConfig, getTransferState } from './dlna.js';
import { store } from './store.js';
import { logInfo, logWarn, logError } from './logger.js';

const LINK_STORAGE = 'a7clut.cameraLink.v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readLastLink() {
  try {
    const v = JSON.parse(localStorage.getItem(LINK_STORAGE) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch (_) {
    return {};
  }
}

function saveLastLink(patch) {
  const next = { ...readLastLink(), ...patch };
  try { localStorage.setItem(LINK_STORAGE, JSON.stringify(next)); } catch (_) {}
  return next;
}

export function getLastCameraLink() {
  return readLastLink();
}

/**
 * 执行解析出的相机连接信息：Wi-Fi 凭据先交给系统连接，再尝试 DLNA；IP 信息直接写地址并连接。
 * 注意：不保存 Wi-Fi 密码到 localStorage，只在本次调用中传给系统。
 */
export async function connectFromPayload(payload, { onStatus = null, onDlnaStart = null } = {}) {
  if (!payload || !payload.kind) return { ok: false, error: '无法识别连接信息' };
  const status = (s) => { try { if (onStatus) onStatus(s); } catch (_) {} };

  if (payload.kind === 'wifi') {
    status(`正在请求连接相机 Wi-Fi「${payload.ssid}」…`);
    logInfo('camera-link', 'wifi.request', `format=${payload.format} ssid=${payload.ssid} pass=${payload.password ? '有' : '无'}`);
    // 所有扫码/NFC 的 Wi-Fi 凭据都优先走 WifiNetworkSpecifier：
    // 这样即使手机正连着家里 Wi-Fi，也能直接连上相机热点，并把相机私网请求绑定到该热点网络。
    status(`正在直连相机热点「${payload.ssid}」（优先 5GHz，已连其他 Wi-Fi 也会自动切换）…`);
    const joinStart = Date.now();
    logInfo('camera-link', 'wifi.joinStart', `ssid=${payload.ssid} pass=${payload.password ? '有' : '无'} len=${(payload.password || '').length}`);
    let r = await wifiJoin(payload.ssid, payload.password);
    logInfo('camera-link', 'wifi.joinResult', `${r && r.ok ? 'ok' : 'fail'} ${Date.now() - joinStart}ms ${(r && r.message) || ''}`);
    if (!r || !r.ok) {
      logWarn('camera-link', 'wifi.joinFallback', (r && r.message) || '自动连接热点失败，改用系统添加网络');
      status(`自动连接热点未成功，改为系统添加网络「${payload.ssid}」…`);
      r = await wifiConnect(payload.ssid, payload.password);
    }
    if (!r || !r.ok) {
      const msg = (r && r.message) || 'Wi-Fi 连接已取消';
      logWarn('camera-link', 'wifi.cancel', msg);
      return { ok: false, error: msg };
    }
    saveLastLink({ ssid: payload.ssid, format: payload.format, at: Date.now() });
    status(`已确认 Wi-Fi「${payload.ssid}」，等待相机热点并读取相册…`);
    logInfo('camera-link', 'wifi.confirmed', payload.ssid);
    await sleep(1800);
    let lastErr = '';
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (getTransferState().connecting) { await sleep(500); continue; }
      try { if (onDlnaStart) onDlnaStart(); } catch (_) {}
      const ok = await connectCamera();
      if (ok) return { ok: true, message: `已连接「${payload.ssid}」并读取相册` };
      lastErr = getTransferState().lastError || '';
      if (attempt < 2) {
        status('等待相机网络就绪，正在重试…');
        await sleep(1400);
      }
    }
    return {
      ok: false,
      error: `已连接 Wi-Fi「${payload.ssid}」，但还没读到 DLNA 相册${lastErr ? `（${lastErr}）` : ''}。请把相机停在「发送到智能手机 → 在智能手机上选择」后再点「连接并读取相册」`,
    };
  }

  if (payload.kind === 'camera') {
    const ip = String(payload.ip || '').trim();
    if (!ip) return { ok: false, error: '二维码里没有相机 IP' };
    const port = Number(payload.port) || 64321;
    saveTransferConfig({ ip, port });
    try {
      // 7790 LUT 管理与 DLNA 用同一个相机 IP；端口保持不变
      store.update({ camera: { ...store.camera, ip } });
    } catch (_) {}
    saveLastLink({ ip, port, name: payload.name || ip, at: Date.now() });
    logInfo('camera-link', 'camera.addr', `${ip}:${port}`);
    status(`已写入相机地址 ${ip}:${port}，正在读取相册…`);
    try { if (onDlnaStart) onDlnaStart(); } catch (_) {}
    const ok = await connectCamera();
    if (ok) return { ok: true, message: `已连接 ${ip}:${port} 并读取相册` };
    return { ok: false, error: getTransferState().lastError || '读取相册失败' };
  }

  return { ok: false, error: '不支持的连接信息类型' };
}

/**
 * 蓝牙唤醒相机热点并连接：BLE 订阅 CC01/CC05 通知触发机身模组（或写 CC08）→ 读 CC06/CC07 → 连接热点 → 读 DLNA 相册。
 * 相机需开启蓝牙；A7C 需部署新版「导图与LUT」模组。
 */
export async function bleWakeAndConnect({ onStatus = null, onDlnaStart = null } = {}) {
  const status = (s) => { try { if (onStatus) onStatus(s); } catch (_) {} };
  status('正在通过蓝牙唤醒相机热点（首次请在相机上确认连接）…');
  logInfo('camera-link', 'ble.start', '');
  const r = await bleWake();
  if (!r || !r.ok) {
    const err = (r && r.message) || '蓝牙唤醒失败';
    logWarn('camera-link', 'ble.fail', err);
    return { ok: false, error: err };
  }
  const ssid = String(r.ssid || '').trim();
  if (!ssid) {
    logWarn('camera-link', 'ble.noSsid', r.message || '');
    return { ok: false, error: r.message || '蓝牙已连接相机，但没有读到热点名称' };
  }
  logInfo('camera-link', 'ble.ok', `ssid=${ssid} pass=${r.password ? '有' : '无'} code=${r.code}`);
  status(`蓝牙已唤醒热点「${ssid}」，正在连接相机 Wi-Fi…`);
  return connectFromPayload(
    { kind: 'wifi', format: 'BLE', ssid, password: r.password || '' },
    { onStatus, onDlnaStart },
  );
}

/** 调起原生扫码界面，解析并连接 */
export async function scanQrAndConnect({ onStatus = null, onDlnaStart = null } = {}) {
  const status = (s) => { try { if (onStatus) onStatus(s); } catch (_) {} };
  status('请对准相机屏幕上的二维码…');
  const r = await scanQr();
  if (!r || !r.ok) {
    const err = (r && r.error) || '扫码已取消';
    if (err !== 'cancelled') logWarn('camera-link', 'qr.fail', err);
    return { ok: false, cancelled: err === 'cancelled', error: err === 'cancelled' ? '' : err };
  }
  const text = String(r.text || '').trim();
  logInfo('camera-link', 'qr.scan', text ? text.slice(0, 120) : '(空)');
  const payload = parseCameraPayload(text);
  if (!payload) {
    logWarn('camera-link', 'qr.unparsed', text.slice(0, 120));
    return { ok: false, error: '不是相机的连接二维码（支持 W01 / WIFI / CAMERA / IP / URL 格式）' };
  }
  logInfo('camera-link', 'qr.parsed', payload.kind === 'wifi' ? `wifi ${payload.format} ${payload.ssid}` : `camera ${payload.ip}:${payload.port}`);
  status(payload.kind === 'wifi' ? `识别到相机 Wi-Fi「${payload.ssid}」` : `识别到相机地址 ${payload.ip}:${payload.port}`);
  return connectFromPayload(payload, { onStatus, onDlnaStart });
}

/**
 * 处理原生前台 NFC 分发传来的 NDEF 记录（payload 见 MainActivity.readNfcIntent）。
 * 返回 {parsed, records}；解析失败时把每条记录写进日志，便于真机确认 Sony 私有标签格式。
 */
export function inspectNfcPayload(nativePayload) {
  const p = nativePayload || {};
  const tech = Array.isArray(p.tech) ? p.tech.map(String) : [];
  const techShort = tech.map((t) => t.split('.').pop()).filter(Boolean);
  const isFeliCa = techShort.some((t) => t === 'NfcF');
  const { parsed, records } = parseNfcRecords(p);
  const desc = records.map((x) => `[${x.type}] len=${x.len} ${x.summary}`).join(' | ');
  logInfo('camera-link', 'nfc.tag', `${records.length} records tech=${techShort.join(',') || '-'}${desc ? ` | ${desc}` : ''}`);
  if (!parsed) {
    logWarn('camera-link', 'nfc.unparsed', `tech=${techShort.join(',') || '-'} records=${records.map((x) => `${x.type}:${x.hex}`).join(' | ') || '(无 NDEF 记录)'}`);
    if (records.length === 0 && isFeliCa) logInfo('camera-link', 'nfc.cameraFeliCa', '相机 NFC 无标准 NDEF，改走蓝牙唤醒');
  } else {
    logInfo('camera-link', 'nfc.parsed', parsed.kind === 'wifi' ? `wifi ${parsed.format} ${parsed.ssid}` : `camera ${parsed.ip}:${parsed.port}`);
  }
  return { parsed, records, tech, techShort, isFeliCa };
}