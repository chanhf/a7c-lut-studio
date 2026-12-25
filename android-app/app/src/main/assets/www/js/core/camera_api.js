// 相机 7790 LUT 服务共享客户端：连接信息来自 store.camera（设置页/相机组件共用）。
import { LutConfig } from '../config.js';
import { store } from './store.js';
import { httpRequest } from './bridge.js';
import { logDebug, logWarn } from './logger.js';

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
  err.code = (data && data.code) || (resp.status === 401 ? 'bad_token' : (resp.status === 409 ? 'exists' : ''));
  err.status = resp.status || 0;
  logWarn('camera', 'api 失败', `${method} ${path} · status=${err.status} · code=${err.code || '-'} · ${err.message}`);
  throw err;
}

export function uploadPackToCamera(pack, bytes, { stem, overwrite = false } = {}) {
  const name = stem || String(pack && (pack.stem || pack.name) || 'pack').replace(/\.bin$/i, '');
  const url = `/api/v1/packs/${encodeURIComponent(name)}${overwrite ? '?overwrite=1' : ''}`;
  return cameraApi('PUT', url, {
    body: bytes,
    headers: { 'Content-Type': 'application/octet-stream' },
    timeoutMs: Math.max(LutConfig.camera.timeoutMs, 30000),
  });
}