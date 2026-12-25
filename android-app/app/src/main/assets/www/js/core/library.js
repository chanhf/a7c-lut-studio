// 在线滤镜库（兼容 Cloudflare Pages 根地址、index.json 直链、GitHub 仓库链接）
import { LutConfig } from '../config.js';
import { httpRequest } from './bridge.js';
import { sha256Hex } from './bytes.js';
import { parseZvlook } from './zvlook.js';

function jsdelivrForRaw(rawUrl) {
  // raw.githubusercontent.com/user/repo/branch/path -> cdn.jsdelivr.net/gh/user/repo@branch/path
  let u;
  try { u = new URL(rawUrl); } catch (_) { return []; }
  if (u.hostname.toLowerCase() !== 'raw.githubusercontent.com') return [];
  const parts = u.pathname.replace(/^\/+/, '').split('/').filter(Boolean);
  if (parts.length < 3) return [];
  const [user, repo, ...rest] = parts;
  // 分支名可能是 main/master；其余情况下把第三段当分支
  return [`https://cdn.jsdelivr.net/gh/${user}/${repo}@${rest[0]}/${rest.slice(1).join('/')}`];
}

export function resolveLibraryUrls(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) throw new Error('滤镜库地址为空');
  let input = raw;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(input)) input = `https://${input}`;
  let u;
  try {
    u = new URL(input);
  } catch (_) {
    throw new Error('滤镜库地址格式不正确');
  }
  const host = u.hostname.toLowerCase();

  if (host === 'github.com') {
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts.length >= 2) {
      const [user, repo, kind, branch, ...rest] = parts;
      if ((kind === 'blob' || kind === 'tree') && branch) {
        const pathParts = rest.slice();
        const target = pathParts.join('/');
        const finalPath = target.toLowerCase().endsWith('.json')
          ? target
          : (target ? `${target}/index.json` : 'index.json');
        const rawUrl = `https://raw.githubusercontent.com/${user}/${repo}/${branch}/${finalPath}`;
        return [
          `https://cdn.jsdelivr.net/gh/${user}/${repo}@${branch}/${finalPath}`,
          rawUrl,
        ];
      }
      if (parts.length === 2) {
        return [
          `https://cdn.jsdelivr.net/gh/${user}/${repo}@main/index.json`,
          `https://cdn.jsdelivr.net/gh/${user}/${repo}@master/index.json`,
          `https://raw.githubusercontent.com/${user}/${repo}/main/index.json`,
          `https://raw.githubusercontent.com/${user}/${repo}/master/index.json`,
        ];
      }
    }
  }

  if (host === 'raw.githubusercontent.com') {
    const path = u.pathname.replace(/^\/+/, '');
    const finalRaw = path.toLowerCase().endsWith('.json')
      ? u.href
      : `https://raw.githubusercontent.com/${path.replace(/\/+$/, '')}/index.json`;
    return [...jsdelivrForRaw(finalRaw), finalRaw];
  }

  if (host === 'cdn.jsdelivr.net') {
    // jsDelivr 地址原样优先，再补一个 raw.githubusercontent 回退
    const urls = [u.href];
    const m = u.pathname.match(/^\/gh\/([^/]+)\/([^/@]+)@([^/]+)\/(.+)$/);
    if (m) urls.push(`https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}/${m[4]}`);
    return urls;
  }

  if (u.pathname.toLowerCase().endsWith('.json')) return [u.href];
  const dirPath = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`;
  return [`${u.protocol}//${u.host}${dirPath}index.json`];
}

function stemOf(file) {
  const s = String(file || '').split('?')[0].split('#')[0];
  const name = s.substring(s.lastIndexOf('/') + 1);
  return name.replace(/\.bin$/i, '') || 'pack';
}

function normalizeManifest(data, indexUrl) {
  const list = Array.isArray(data) ? data : (data && (data.packs || data.items || data.library));
  if (!Array.isArray(list)) throw new Error('index.json 里没有 packs 数组');
  const title = (data && !Array.isArray(data) && (data.name || data.title)) || '滤镜库';
  const description = (data && !Array.isArray(data) && (data.description || data.desc)) || '';
  const packs = [];
  for (const item of list) {
    let obj;
    if (typeof item === 'string') {
      obj = { file: item, name: stemOf(item), title: stemOf(item) };
    } else if (item && typeof item === 'object') {
      obj = { ...item };
    } else {
      continue;
    }
    const file = obj.file || obj.path || obj.url || obj.bin || `${obj.name || 'pack'}.bin`;
    let url;
    try {
      url = new URL(file, indexUrl).href;
    } catch (_) {
      continue;
    }
    const name = String(obj.name || stemOf(file));
    const tags = Array.isArray(obj.tags) ? obj.tags.map(String) : [];
    packs.push({
      name,
      title: String(obj.title || obj.displayName || obj.name || stemOf(file)),
      description: String(obj.description || obj.desc || ''),
      author: String(obj.author || ''),
      file,
      url,
      size: Number(obj.size || 0),
      sha256: String(obj.sha256 || '').toLowerCase(),
      tags,
      cover: obj.cover ? new URL(String(obj.cover), indexUrl).href : '',
    });
  }
  if (!packs.length) throw new Error('index.json 的 packs 为空');
  return { title, description, packs };
}

export async function fetchLibraryIndex(rawInput) {
  const candidates = resolveLibraryUrls(rawInput);
  let lastError = '';
  for (const url of candidates) {
    const resp = await httpRequest({ method: 'GET', url, timeoutMs: LutConfig.library.timeoutMs });
    if (!resp.ok) {
      lastError = resp.error || `HTTP ${resp.status}`;
      continue;
    }
    let data;
    try {
      data = JSON.parse(resp.text);
    } catch (e) {
      lastError = `JSON 解析失败：${e.message}`;
      continue;
    }
    let normalized;
    try {
      normalized = normalizeManifest(data, url);
    } catch (e) {
      lastError = e.message;
      continue;
    }
    return { indexUrl: url, ...normalized };
  }
  throw new Error(lastError || '滤镜库加载失败');
}

export async function downloadLibraryPack(pack) {
  const resp = await httpRequest({
    method: 'GET',
    url: pack.url,
    timeoutMs: Math.max(LutConfig.library.timeoutMs, 30000),
  });
  if (!resp.ok) throw new Error(`下载失败：${resp.error || `HTTP ${resp.status}`}`);
  const bytes = resp.bytes;
  if (bytes.length > LutConfig.library.maxDownloadBytes) {
    throw new Error('下载文件超过上限');
  }
  if (pack.size && bytes.length !== pack.size) {
    throw new Error(`大小不符：期望 ${pack.size} B，实际 ${bytes.length} B`);
  }
  if (pack.sha256) {
    const actual = await sha256Hex(bytes);
    if (actual && actual !== pack.sha256) {
      throw new Error('SHA-256 校验失败');
    }
  }
  parseZvlook(bytes); // 验证 ZVLOOK01 与 CRC
  return bytes;
}