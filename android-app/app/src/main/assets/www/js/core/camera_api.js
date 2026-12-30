// 相机 7790 LUT 服务共享客户端：连接信息来自 store.camera（设置页/相机组件共用）。
import { LutConfig } from '../config.js';
import { store } from './store.js';
import { httpRequest } from './bridge.js';
import { crc32 } from './crc32.js';
import { logDebug, logWarn } from './logger.js';

export function isCameraAsciiStem(name) {
  const s = String(name || '');
  return /^[A-Za-z0-9._-]{1,56}$/.test(s) && !s.startsWith('.') && !s.endsWith('.');
}

// 旧版相机模组只接受 ASCII 包名；生成稳定、可读前缀 + CRC32 后缀的兼容包名。
export function cameraAsciiFallbackStem(name) {
  const raw = String(name || '').replace(/\.bin$/i, '').trim();
  const hash = crc32(new TextEncoder().encode(raw)).toString(16).padStart(8, '0');
  let base = raw
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
    .replace(/_+/g, '_')
    .slice(0, 40)
    .replace(/[._-]+$/g, '');
  if (!base || !/[A-Za-z0-9]/.test(base)) base = 'pack';
  return `${base}_${hash}`.slice(-56).replace(/^[._]+/, 'p');
}

export function cameraBaseUrl() {
  const ip = (store.camera && store.camera.ip) || LutConfig.camera.defaultIp;
  const port = (store.camera && store.camera.port) || LutConfig.camera.defaultPort;
  return `http://${ip}:${port}`;
}

export function cameraErrorText(e) {
  if (!e) return '未知错误';
  if (e.code === 'bad_token') {
    return '相机要求口令：请在设置里填写 SD 卡 ZVC/CONFIG.TXT 里的 6 位口令后重试';
  }
  if (e.code === 'sd_not_mounted') return 'SD 卡未挂载：请检查相机里的 SD 卡';
  if (e.code === 'exists') return '相机上已有同名包，需要确认覆盖';
  if (e.code === 'bad_name') return e.message || '相机不接受该包名，请改用英文、数字或中文以外的安全字符';
  if (e.code === 'sd_io') return `相机读写 SD 卡失败：${e.message || e}`;
  if (e.status === 0 || /网络请求失败|Failed to fetch|NetworkError/i.test(e.message || '')) {
    return `连接失败：请确认已连上相机 Wi-Fi、IP/端口正确、相机端「导图与LUT」模块已启用（${e.message || e}）`;
  }
  return e.message || String(e);
}

export async function cameraApi(method, path, { body = null, headers = {}, timeoutMs } = {}) {
  const h = { ...headers };
  if (store.camera && store.camera.token) h['X-Cam-Token'] = store.camera.token;
  logDebug('camera', 'api 请求', `${method} ${path}${body ? ` · ${body.length} B` : ''}`);
  const resp = await httpRequest({
    method,
    url: cameraBaseUrl() + path,
    headers: h,
    body,
    timeoutMs: timeoutMs || LutConfig.camera.timeoutMs,
  });
  logDebug('camera', 'api 响应', `${method} ${path} · status=${resp.status} · ${resp.bytes ? resp.bytes.length : 0} B`);
  let data = null;
  if (resp.text) {
    try { data = JSON.parse(resp.text); } catch (_) {}
  }
  if (resp.ok && (!data || data.ok !== false)) {
    return data || {};
  }
  const err = new Error(
    (data && (data.message || data.error)) ||
    resp.error ||
    (resp.status ? `HTTP ${resp.status}` : '请求失败')
  );
  err.code = (data && (data.code || data.error)) || (resp.status === 401 ? 'bad_token' : (resp.status === 409 ? 'exists' : ''));
  err.status = resp.status || 0;
  logWarn('camera', 'api 失败', `${method} ${path} · status=${err.status} · code=${err.code || '-'} · ${err.message}`);
  throw err;
}

export async function uploadPackToCamera(pack, bytes, { stem, overwrite = false } = {}) {
  const name = stem || String(pack && (pack.stem || pack.name) || 'pack').replace(/\.bin$/i, '');
  const put = async (uploadName) => {
    const url = `/api/v1/packs/${encodeURIComponent(uploadName)}${overwrite ? '?overwrite=1' : ''}`;
    try {
      const d = await cameraApi('PUT', url, {
        body: bytes,
        headers: { 'Content-Type': 'application/octet-stream' },
        timeoutMs: Math.max(LutConfig.camera.timeoutMs, 30000),
      });
      d.__uploadedName = uploadName;
      return d;
    } catch (e) {
      if (e) e.uploadName = uploadName;
      throw e;
    }
  };
  try {
    return await put(name);
  } catch (e) {
    if (!e || e.code !== 'bad_name' || isCameraAsciiStem(name)) throw e;
    const alt = cameraAsciiFallbackStem(name);
    logWarn('camera', '旧版相机模块拒绝非 ASCII 包名，改用兼容包名重试', `${name} → ${alt}`);
    try {
      const d = await put(alt);
      d.__aliased = true;
      d.__requestedName = name;
      return d;
    } catch (e2) {
      if (e2) {
        e2.aliased = true;
        e2.requestedName = name;
        e2.uploadName = e2.uploadName || alt;
      }
      throw e2;
    }
  }
}