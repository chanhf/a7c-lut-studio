// 与 Android WebView 壳通信：文件选择 + HTTP 请求（绕过浏览器 CORS / 相机跨域）。
// 桌面浏览器直接打开时回退到 <input type=file> 与 fetch，方便你排版预览。
import { LutConfig } from '../config.js';
import { base64ToBytes, bytesToBase64, bytesToUtf8, utf8ToBytes } from './bytes.js';

const pendingHttp = new Map();
const pendingPick = new Map();
const pendingDownload = new Map();
const pendingQr = new Map();
const pendingWifi = new Map();
const pendingBle = new Map();
const pendingFileAction = new Map();
const pendingUiImport = new Map();
const pendingUiClear = new Map();
let seq = 0;

export function hasNativeBridge() {
  return typeof window !== 'undefined' &&
    typeof window.AndroidLut !== 'undefined' &&
    window.AndroidLut !== null;
}

function nextId(prefix) {
  seq += 1;
  return `${prefix}_${Date.now().toString(36)}_${seq}`;
}

if (typeof window !== 'undefined' && !window.__lutNative) {
  window.__lutNative = {
    onHttp(id, payloadJson) {
      const pending = pendingHttp.get(id);
      if (!pending) return;
      pendingHttp.delete(id);
      let payload;
      try {
        payload = typeof payloadJson === 'string' ? JSON.parse(payloadJson) : payloadJson;
      } catch (e) {
        pending.resolve({ ok: false, status: 0, error: `桥返回数据解析失败：${e.message}` });
        return;
      }
      const bytes = payload.base64 ? base64ToBytes(payload.base64) : new Uint8Array(0);
      pending.resolve({
        ok: !!payload.ok,
        status: Number(payload.status || 0),
        bytes,
        text: bytesToUtf8(bytes),
        error: payload.error || '',
      });
    },
    onFilePicked(id, ok, name, base64, error) {
      const pending = pendingPick.get(id);
      if (!pending) return;
      pendingPick.delete(id);
      if (ok) {
        try {
          pending.resolve({ name: name || 'pack.bin', bytes: base64ToBytes(base64 || '') });
        } catch (e) {
          pending.reject(new Error(`文件解码失败：${e.message}`));
        }
      } else {
        if (error === 'cancelled') {
          pending.resolve(null);
        } else {
          pending.reject(new Error(error || '选择文件失败'));
        }
      }
    },
    onUiImported(id, ok, count, error) {
      const pending = pendingUiImport.get(id);
      if (!pending) return;
      pendingUiImport.delete(id);
      if (!ok && error === 'cancelled') pending.resolve(null);
      else pending.resolve({ ok: !!ok, count: Number(count) || 0, error: error || '' });
    },
    onUiCleared(id, ok, error) {
      const pending = pendingUiClear.get(id);
      if (!pending) return;
      pendingUiClear.delete(id);
      pending.resolve({ ok: !!ok, error: error || '' });
    },
    onDownloadProgress(id, downloaded, total) {
      const pending = pendingDownload.get(id);
      if (pending && pending.onProgress) {
        try { pending.onProgress(Number(downloaded) || 0, Number(total) || 0); } catch (_) {}
      }
    },
    onDownload(id, ok, savedPath, bytes, error) {
      const pending = pendingDownload.get(id);
      if (!pending) return;
      pendingDownload.delete(id);
      pending.resolve({
        ok: !!ok,
        path: savedPath || '',
        bytes: Number(bytes) || 0,
        error: error || '',
      });
    },
    onQrScan(id, ok, text, error) {
      const pending = pendingQr.get(id);
      if (!pending) return;
      pendingQr.delete(id);
      pending.resolve({ ok: !!ok, text: text || '', error: error || '' });
    },
    onWifiConnect(id, ok, message) {
      const pending = pendingWifi.get(id);
      if (!pending) return;
      pendingWifi.delete(id);
      pending.resolve({ ok: !!ok, message: message || '' });
    },
    onBleLog(id, message) {
      try {
        document.dispatchEvent(new CustomEvent('a7clut:ble-log', { detail: { id: id || '', message: message || '' } }));
      } catch (_) {}
    },
    onBleWake(id, ok, ssid, password, message, code) {
      const pending = pendingBle.get(id);
      if (!pending) return;
      pendingBle.delete(id);
      pending.resolve({
        ok: !!ok,
        ssid: ssid || '',
        password: password || '',
        message: message || '',
        code: Number(code) || 0,
      });
    },
    onFileAction(id, ok, action, name, message) {
      const pending = pendingFileAction.get(id);
      if (!pending) return;
      pendingFileAction.delete(id);
      pending.resolve({ ok: !!ok, action: action || '', name: name || '', message: message || '' });
    },
    onNfcTag(payloadJson) {
      // 原生读到 NFC 标签：转成 DOM 事件交给 camera_link 处理（也便于调试日志记录）
      let payload = payloadJson;
      if (typeof payloadJson === 'string') {
        try { payload = JSON.parse(payloadJson); } catch (_) { payload = { raw: payloadJson, records: [] }; }
      }
      // 组件可能还没挂载/监听（冷启动时序）：先暂存最后一条，连接页挂载后会主动取走
      window.__lastNfcPayload = payload || {};
      window.__lastNfcConsumed = false;
      try {
        document.dispatchEvent(new CustomEvent('a7clut:nfc-tag', { detail: payload || {} }));
      } catch (_) {}
    },
  };
}

/** 领取冷启动/页面前到达的 NFC 标签（原生 pending 优先，其次暂存的 last payload） */
export function pullPendingNfc() {
  try {
    if (hasNativeBridge() && typeof window.AndroidLut.consumePendingNfc === 'function') {
      const raw = window.AndroidLut.consumePendingNfc();
      if (raw) {
        let payload = raw;
        if (typeof raw === 'string') {
          try { payload = JSON.parse(raw); } catch (_) { payload = { raw, records: [] }; }
        }
        return payload || null;
      }
    }
  } catch (_) {}
  if (window.__lastNfcPayload && !window.__lastNfcConsumed) return window.__lastNfcPayload;
  return null;
}

/** 蓝牙唤醒相机热点（BLE 8000CC00）：进度走 a7clut:ble-log 事件，返回 {ok,ssid,password,message,code} */
export function bleWake() {
  if (!hasNativeBridge() || typeof window.AndroidLut.bleWake !== 'function') {
    return Promise.resolve({ ok: false, ssid: '', password: '', message: '当前环境不支持蓝牙唤醒（需在 Android App 内使用）', code: -1 });
  }
  return new Promise((resolve) => {
    const id = nextId('ble');
    pendingBle.set(id, { resolve });
    try {
      window.AndroidLut.bleWake(id);
    } catch (e) {
      pendingBle.delete(id);
      resolve({ ok: false, ssid: '', password: '', message: `蓝牙唤醒调用失败：${e.message || e}`, code: -1 });
    }
  });
}

/** Android 10+ 用 WifiNetworkSpecifier 直接连接相机热点并绑定相机网络；无该桥时回退 wifiConnect */
export function wifiJoin(ssid, password) {
  if (!hasNativeBridge() || typeof window.AndroidLut.joinWifi !== 'function') {
    return wifiConnect(ssid, password);
  }
  const s = String(ssid || '').trim();
  if (!s) return Promise.resolve({ ok: false, message: 'Wi-Fi 名称为空' });
  return new Promise((resolve) => {
    const id = nextId('join');
    pendingWifi.set(id, { resolve });
    try {
      window.AndroidLut.joinWifi(id, s, String(password || ''));
    } catch (e) {
      pendingWifi.delete(id);
      resolve({ ok: false, message: `连接相机热点调用失败：${e.message || e}` });
    }
  });
}

export function httpRequest({ method = 'GET', url, headers = {}, body = null, timeoutMs = LutConfig.library.timeoutMs } = {}) {
  if (!url) return Promise.reject(new Error('请求地址为空'));

  if (hasNativeBridge() && typeof window.AndroidLut.httpRequest === 'function') {
    return new Promise((resolve) => {
      const id = nextId('http');
      pendingHttp.set(id, { resolve });
      let bodyB64 = '';
      if (body instanceof Uint8Array) {
        bodyB64 = bytesToBase64(body);
      } else if (typeof body === 'string' && body.length > 0) {
        bodyB64 = bytesToBase64(utf8ToBytes(body));
      }
      try {
        window.AndroidLut.httpRequest(
          id,
          String(method || 'GET').toUpperCase(),
          String(url),
          JSON.stringify(headers || {}),
          bodyB64,
          false,
        );
      } catch (e) {
        pendingHttp.delete(id);
        resolve({ ok: false, status: 0, error: `原生桥调用失败：${e.message}`, bytes: new Uint8Array(0), text: '' });
      }
    });
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  const opts = {
    method: String(method || 'GET').toUpperCase(),
    headers: { ...(headers || {}) },
    signal: controller ? controller.signal : undefined,
  };
  if (body !== null && body !== undefined && opts.method !== 'GET' && opts.method !== 'HEAD') {
    opts.body = body;
  }
  return fetch(url, opts)
    .then(async (resp) => {
      const buf = await resp.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const text = bytesToUtf8(bytes);
      if (!resp.ok) {
        return { ok: false, status: resp.status, bytes, text, error: `HTTP ${resp.status} ${resp.statusText || ''}`.trim() };
      }
      return { ok: true, status: resp.status, bytes, text, error: '' };
    })
    .catch((e) => ({
      ok: false,
      status: 0,
      bytes: new Uint8Array(0),
      text: '',
      error: `网络请求失败：${e.message || e}`,
    }))
    .finally(() => {
      if (timer) clearTimeout(timer);
    });
}

export async function httpGetText(url, headers = {}, timeoutMs = LutConfig.library.timeoutMs) {
  const r = await httpRequest({ method: 'GET', url, headers, timeoutMs });
  if (!r.ok) throw new Error(r.error || `HTTP ${r.status}`);
  return r.text;
}

export async function httpGetBytes(url, headers = {}, timeoutMs = LutConfig.library.timeoutMs) {
  const r = await httpRequest({ method: 'GET', url, headers, timeoutMs });
  if (!r.ok) throw new Error(r.error || `HTTP ${r.status}`);
  return r.bytes;
}

function pickWithNativeOrInput(nativeMethodName, accept) {
  if (hasNativeBridge() && typeof window.AndroidLut[nativeMethodName] === 'function') {
    return new Promise((resolve, reject) => {
      const id = nextId('pick');
      pendingPick.set(id, { resolve, reject });
      try {
        window.AndroidLut[nativeMethodName](id);
      } catch (e) {
        pendingPick.delete(id);
        reject(new Error(`原生选择器调用失败：${e.message}`));
      }
    });
  }

  // 桌面浏览器回退：普通 <input type=file>
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    document.body.appendChild(input);
    let settled = false;
    const cleanup = () => {
      if (input.parentNode) input.parentNode.removeChild(input);
    };
    input.addEventListener('change', async () => {
      if (settled) return;
      settled = true;
      const file = input.files && input.files[0];
      cleanup();
      if (!file) {
        resolve(null);
        return;
      }
      try {
        const buf = await file.arrayBuffer();
        resolve({ name: file.name, bytes: new Uint8Array(buf) });
      } catch (e) {
        reject(new Error(`读取文件失败：${e.message}`));
      }
    });
    window.addEventListener('focus', () => {
      setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve(null);
        }
      }, 600);
    }, { once: true });
    input.click();
  });
}

export function scanQr() {
  if (!hasNativeBridge() || typeof window.AndroidLut.scanQr !== 'function') {
    return Promise.resolve({ ok: false, text: '', error: '当前环境不支持扫码（需在 Android App 内使用）' });
  }
  return new Promise((resolve) => {
    const id = nextId('qr');
    pendingQr.set(id, { resolve });
    try {
      window.AndroidLut.scanQr(id);
    } catch (e) {
      pendingQr.delete(id);
      resolve({ ok: false, text: '', error: `扫码调用失败：${e.message || e}` });
    }
  });
}

export function wifiConnect(ssid, password) {
  if (!hasNativeBridge() || typeof window.AndroidLut.connectWifi !== 'function') {
    return Promise.resolve({ ok: false, message: '当前环境不支持自动连接 Wi-Fi（需在 Android App 内使用）' });
  }
  const s = String(ssid || '').trim();
  if (!s) return Promise.resolve({ ok: false, message: 'Wi-Fi 名称为空' });
  return new Promise((resolve) => {
    const id = nextId('wifi');
    pendingWifi.set(id, { resolve });
    try {
      window.AndroidLut.connectWifi(id, s, String(password || ''));
    } catch (e) {
      pendingWifi.delete(id);
      resolve({ ok: false, message: `Wi-Fi 连接调用失败：${e.message || e}` });
    }
  });
}

export function hasNfcBridge() {
  return hasNativeBridge() && typeof window.AndroidLut.nfcStatus === 'function';
}

/** 同步读取手机「下载/A7CLUT」实际文件列表；无原生桥时返回 []。 */
export function listNativeDownloads() {
  if (!hasNativeBridge() || typeof window.AndroidLut.listDownloads !== 'function') return [];
  try {
    const raw = window.AndroidLut.listDownloads();
    const data = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {});
    return Array.isArray(data.files) ? data.files : [];
  } catch (e) {
    return [];
  }
}

function fileAction(method, fileName) {
  if (!hasNativeBridge() || typeof window.AndroidLut[method] !== 'function') {
    return Promise.resolve({ ok: false, action: method, name: fileName || '', message: '当前环境不支持（需在 Android App 内使用）' });
  }
  return new Promise((resolve) => {
    const id = nextId('file');
    pendingFileAction.set(id, { resolve });
    try {
      window.AndroidLut[method](id, String(fileName || ''));
    } catch (e) {
      pendingFileAction.delete(id);
      resolve({ ok: false, action: method, name: fileName || '', message: `调用失败：${e.message || e}` });
    }
  });
}

export function openDownloadedFile(fileName) {
  return fileAction('openDownload', fileName);
}

export function deleteDownloadedFile(fileName) {
  return fileAction('deleteDownload', fileName);
}

export function pickBin() {
  return pickWithNativeOrInput('pickBin', '.bin,application/octet-stream');
}

export function pickImage() {
  return pickWithNativeOrInput('pickImage', 'image/*');
}

/** 是否支持 App 内导入 UI 修改包（免重新打包 APK） */
export function hasUiOverlayBridge() {
  return hasNativeBridge() && typeof window.AndroidLut.pickUiZip === 'function';
}

/** 查询当前外部 UI 覆盖状态：{files, bytes} */
export function uiOverlayStatus() {
  try {
    if (hasNativeBridge() && typeof window.AndroidLut.uiOverlayStatus === 'function') {
      const raw = window.AndroidLut.uiOverlayStatus();
      const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return { files: Number(obj && obj.files) || 0, bytes: Number(obj && obj.bytes) || 0 };
    }
  } catch (_) {}
  return { files: 0, bytes: 0 };
}

/** 选 zip 并导入到外部 UI 覆盖目录；取消返回 null */
export function pickUiZip() {
  if (!hasUiOverlayBridge()) {
    return Promise.resolve({ ok: false, count: 0, error: '当前环境不支持导入 UI 修改包（需在 Android App 内使用）' });
  }
  return new Promise((resolve) => {
    const id = nextId('ui');
    pendingUiImport.set(id, { resolve });
    try {
      window.AndroidLut.pickUiZip(id);
    } catch (e) {
      pendingUiImport.delete(id);
      resolve({ ok: false, count: 0, error: `打开文件选择器失败：${e.message || e}` });
    }
  });
}

/** 清除外部 UI 覆盖，恢复 APK 内置界面 */
export function clearUiOverlay() {
  if (!hasUiOverlayBridge() || typeof window.AndroidLut.clearUiOverlay !== 'function') {
    return Promise.resolve({ ok: false, error: '当前环境不支持清除 UI 覆盖' });
  }
  return new Promise((resolve) => {
    const id = nextId('uic');
    pendingUiClear.set(id, { resolve });
    try {
      window.AndroidLut.clearUiOverlay(id);
    } catch (e) {
      pendingUiClear.delete(id);
      resolve({ ok: false, error: `清除界面覆盖失败：${e.message || e}` });
    }
  });
}

/** 在系统浏览器打开外部链接（更新下载页）；浏览器预览时走 window.open */
export function openExternal(url) {
  const u = String(url || '').trim();
  if (!/^https?:\/\//i.test(u)) return false;
  try {
    if (hasNativeBridge() && typeof window.AndroidLut.openExternal === 'function') {
      window.AndroidLut.openExternal(u);
      return true;
    }
    const w = window.open(u, '_blank', 'noopener,noreferrer');
    if (!w) window.location.href = u;
    return true;
  } catch (_) {
    return false;
  }
}

export function showNativeToast(message) {
  try {
    if (hasNativeBridge() && typeof window.AndroidLut.toast === 'function') {
      window.AndroidLut.toast(String(message));
      return true;
    }
  } catch (_) {}
  return false;
}

/**
 * 流式下载（原生桥保存到手机 Download/A7CLUT；浏览器回退为 a[download]）。
 * @returns {Promise<{ok:boolean,path:string,bytes:number,error:string}>}
 */
export function downloadUrl({ url, fileName = 'photo.arw', headers = {}, onProgress = null } = {}) {
  if (!url) return Promise.resolve({ ok: false, path: '', bytes: 0, error: '下载地址为空' });
  if (hasNativeBridge() && typeof window.AndroidLut.downloadUrl === 'function') {
    return new Promise((resolve) => {
      const id = nextId('dl');
      pendingDownload.set(id, { resolve, onProgress });
      try {
        window.AndroidLut.downloadUrl(id, String(url), String(fileName), JSON.stringify(headers || {}));
      } catch (e) {
        pendingDownload.delete(id);
        resolve({ ok: false, path: '', bytes: 0, error: `原生下载调用失败：${e.message}` });
      }
    });
  }
  // 桌面浏览器回退：fetch + blob 下载（无文件系统路径）
  return fetch(url, { headers: headers || {} })
    .then(async (resp) => {
      if (!resp.ok) return { ok: false, path: '', bytes: 0, error: `HTTP ${resp.status}` };
      const buf = await resp.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const blob = new Blob([bytes], { type: 'application/octet-stream' });
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = u;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 30000);
      if (onProgress) onProgress(bytes.length, bytes.length);
      return { ok: true, path: fileName, bytes: bytes.length, error: '' };
    })
    .catch((e) => ({ ok: false, path: '', bytes: 0, error: `下载失败：${e.message || e}` }));
}