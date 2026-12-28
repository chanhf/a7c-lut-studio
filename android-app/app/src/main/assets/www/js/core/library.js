// 在线滤镜库（兼容 Cloudflare Pages 根地址、index.json 直链、GitHub 仓库链接、jsDelivr packs 目录）
import { LutConfig } from '../config.js';
import { httpRequest } from './bridge.js';
import { sha256Hex } from './bytes.js';
import { parseZvlook } from './zvlook.js';

const DIR_PACK_INFO = {
  vsco1: { title: 'VSCO 1 · 经典负片与黑白', desc: '18 条 · VSCO1 整包', tags: ['VSCO', '整包'] },
  vsco2: { title: 'VSCO 2 · 人像负片 / 宝丽来 / 反转片', desc: '18 条 · VSCO2 整包', tags: ['VSCO', '人像'] },
  vsco3: { title: 'VSCO 3 · 反转片精选', desc: '10 条 · VSCO3 整包', tags: ['VSCO', '反转片'] },
  vsco4: { title: 'VSCO 4 · 消费负片与宝丽来', desc: '18 条 · VSCO4 整包', tags: ['VSCO', '胶片'] },
  vsco5: { title: 'VSCO 5 · 经典负片与灯光片', desc: '18 条 · VSCO5 整包', tags: ['VSCO', '灯光片'] },
};

/** 解析 jsDelivr 仓库目录地址（例如 .../gh/user/repo@branch/packs/），用于无 index.json 时走 jsDelivr 文件列表 API */
export function jsdelivrDirParts(rawInput) {
  let input = String(rawInput || '').trim();
  if (!input) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(input)) input = `https://${input}`;
  let u;
  try { u = new URL(input); } catch (_) { return null; }
  if (u.hostname.toLowerCase() !== 'cdn.jsdelivr.net') return null;
  const m = u.pathname.match(/^\/gh\/([^/]+)\/([^/@]+)@([^/]+)\/(.*)$/);
  if (!m) return null;
  const dir = m[4].replace(/^\/+/, '');
  if (!dir || dir.toLowerCase().endsWith('.json')) return null;
  const dirPath = dir.endsWith('/') ? dir : `${dir}/`;
  return {
    user: m[1],
    repo: m[2],
    branch: m[3],
    dir: dirPath,
    baseUrl: `https://cdn.jsdelivr.net/gh/${m[1]}/${m[2]}@${m[3]}/${dirPath}`,
    apiUrl: `https://data.jsdelivr.com/v1/package/gh/${m[1]}/${m[2]}@${m[3]}/flat`,
  };
}

/** 把 jsDelivr flat 文件列表转换成 App 的滤镜库 manifest（仅取目录下的 .bin） */
export function manifestFromJsdelivrFlat(parts, data) {
  const files = Array.isArray(data && data.files) ? data.files : [];
  const prefix = `/${parts.dir}`;
  const packs = [];
  for (const f of files) {
    const full = String((f && f.name) || '');
    if (!full.startsWith(prefix)) continue;
    const rel = full.slice(prefix.length);
    if (!rel || rel.includes('/') || !/\.bin$/i.test(rel)) continue;
    const stem = rel.replace(/\.bin$/i, '');
    if (packs.some((p) => p.name === stem)) continue;
    const info = DIR_PACK_INFO[stem.toLowerCase()] || {};
    const size = Number((f && f.size) || 0);
    const url = `${parts.baseUrl}${encodeURIComponent(rel)}`;
    packs.push({
      name: stem,
      title: info.title || stem,
      description: info.desc || (size ? `ZVLOOK01 滤镜包 · ${Math.round(size / 1024)} KB` : 'ZVLOOK01 滤镜包'),
      file: url,
      url,
      size,
      sha256: '',
      tags: Array.isArray(info.tags) ? info.tags : [],
    });
  }
  packs.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  if (!packs.length) throw new Error('目录里没有 .bin 滤镜包');
  return { name: '在线滤镜库', description: '', packs };
}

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
    // .json 直链原样请求；目录（如 .../packs/）先尝试目录下 index.json，再回退 raw。
    if (u.pathname.toLowerCase().endsWith('.json')) {
      const urls = [u.href];
      const m = u.pathname.match(/^\/gh\/([^/]+)\/([^/@]+)@([^/]+)\/(.+)$/);
      if (m) urls.push(`https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}/${m[4]}`);
      return urls;
    }
    const parts = jsdelivrDirParts(input);
    if (parts) {
      return [
        `${parts.baseUrl}index.json`,
        `https://raw.githubusercontent.com/${parts.user}/${parts.repo}/${parts.branch}/${parts.dir}index.json`,
      ];
    }
    return [u.href];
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
  // jsDelivr packs 目录（无 index.json）回退：通过 jsDelivr data API 列出目录内 .bin 文件
  const parts = jsdelivrDirParts(rawInput);
  if (parts) {
    try {
      const resp = await httpRequest({ method: 'GET', url: parts.apiUrl, timeoutMs: LutConfig.library.timeoutMs });
      if (!resp.ok) throw new Error(resp.error || `HTTP ${resp.status}`);
      const data = JSON.parse(resp.text);
      const manifest = manifestFromJsdelivrFlat(parts, data);
      const normalized = normalizeManifest(manifest, parts.baseUrl);
      return { indexUrl: parts.apiUrl, ...normalized };
    } catch (e) {
      lastError = `${lastError || 'index.json 不存在'}；目录列表失败：${e.message || e}`;
    }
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