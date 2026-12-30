// 检查 GitHub Release 最新版本（对比本机版本；有新版本时返回 APK 下载地址）
import { LutConfig } from '../config.js';
import { httpRequest, openExternal } from './bridge.js';

/** 解析 v1.2.3 / 1.2 / 1 形式的版本号；无效返回 null */
export function parseVersion(raw) {
  const m = String(raw == null ? '' : raw).trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/i);
  if (!m) return null;
  return [Number(m[1]) || 0, Number(m[2]) || 0, Number(m[3]) || 0];
}

/** 比较版本号：a 比 b 新返回 1，相同返回 0，旧返回 -1；无法解析按相同处理 */
export function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

/** 从 Release 数据中选 APK 资产地址；没有资产时按约定文件名拼下载地址，最后回退 Release 页面 */
export function selectApkUrl(release, htmlUrlFallback = '') {
  const assets = Array.isArray(release && release.assets) ? release.assets : [];
  const apk = assets.find((a) => a && /\.apk$/i.test(String(a.name || '')) && a.browser_download_url);
  if (apk) return String(apk.browser_download_url);
  const ver = String((release && release.version) || '').replace(/^v/i, '');
  const base = (LutConfig.update && LutConfig.update.downloadBase) || '';
  if (ver && base) return `${base.replace(/\/$/, '')}/v${ver}/A7C-LUT-Studio-v${ver}.apk`;
  return (release && release.htmlUrl) || htmlUrlFallback || (LutConfig.update && LutConfig.update.releasePageUrl) || '';
}

export async function fetchLatestRelease() {
  const cfg = LutConfig.update || {};
  const apiUrl = cfg.apiUrl || 'https://api.github.com/repos/chanhf/a7c-lut-studio/releases/latest';
  const resp = await httpRequest({
    method: 'GET',
    url: apiUrl,
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': `${LutConfig.appName}/${LutConfig.version}`,
    },
    timeoutMs: cfg.timeoutMs || 12000,
  });
  if (!resp.ok) {
    const status = Number(resp.status) || 0;
    const msg = status === 403 || status === 429
      ? 'GitHub 接口访问受限（频繁请求），请稍后再试'
      : (resp.error || `HTTP ${status || '网络错误'}`);
    const err = new Error(msg);
    err.status = status;
    throw err;
  }
  let data;
  try {
    data = JSON.parse(resp.text || '{}');
  } catch (_) {
    throw new Error('GitHub 返回内容不是有效 JSON');
  }
  const tag = String(data.tag_name || data.name || '').trim();
  const parsed = parseVersion(tag);
  if (!parsed) throw new Error('GitHub Release 未提供有效版本号');
  const version = parsed.join('.');
  const release = {
    version,
    tag: tag || `v${version}`,
    name: String(data.name || ''),
    notes: String(data.body || ''),
    htmlUrl: String(data.html_url || cfg.releasePageUrl || ''),
    publishedAt: String(data.published_at || ''),
    assets: Array.isArray(data.assets) ? data.assets : [],
  };
  release.apkUrl = selectApkUrl(release, release.htmlUrl || cfg.releasePageUrl || '');
  return release;
}

export { openExternal };
