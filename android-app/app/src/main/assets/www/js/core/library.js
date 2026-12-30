// 在线滤镜库（兼容 Cloudflare Pages 根地址、index.json 直链、GitHub 仓库链接、jsDelivr packs 目录）
import { LutConfig } from '../config.js';
import { httpRequest } from './bridge.js';
import { sha256Hex } from './bytes.js';
import { parseZvlook } from './zvlook.js';

// 已知包的精简兜底元数据（README / 在线索引不可用时仍能显示中文说明与作者；列表本身实时读取）
const DIR_PACK_INFO = {
  vsco1: { title: 'VSCO 1 · 经典负片与黑白', desc: '18 条 · VSCO1 整包', author: 'Evan', tags: ['VSCO', '整包'] },
  vsco2: { title: 'VSCO 2 · 人像负片 / 宝丽来 / 反转片', desc: '18 条 · VSCO2 整包', author: 'Evan', tags: ['VSCO', '人像'] },
  vsco3: { title: 'VSCO 3 · 反转片精选', desc: '10 条 · VSCO3 整包', author: 'Evan', tags: ['VSCO', '反转片'] },
  vsco4: { title: 'VSCO 4 · 消费负片与宝丽来', desc: '18 条 · VSCO4 整包', author: 'Evan', tags: ['VSCO', '胶片'] },
  vsco5: { title: 'VSCO 5 · 经典负片与灯光片', desc: '18 条 · VSCO5 整包', author: 'Evan', tags: ['VSCO', '灯光片'] },
  '日夜胶卷': { title: '日夜胶卷 · 13 款电影与胶卷模拟', desc: '13 条 · 日夜胶卷整包', author: '小红书：郑星星儿', tags: ['电影', '胶卷'] },
  glom: { title: 'GLOAM · 16 款胶片与理光风格', desc: '16 条 · GLOAM 整包', author: '小红书：郑星星儿', tags: ['胶片', '理光'] },
  gloam: { title: 'GLOAM · 16 款胶片与理光风格', desc: '16 条 · GLOAM 整包', author: '小红书：郑星星儿', tags: ['胶片', '理光'] },
  '星星净色集-6款': { title: '星星净色集 · 6 款清透色调', desc: '6 条 · 星星净色集整包', author: '小红书：郑星星儿', tags: ['清透', '色调'] },
};

function packInfoFor(stem) {
  const key = String(stem || '').toLowerCase();
  return DIR_PACK_INFO[key] || DIR_PACK_INFO[String(stem || '')] || {};
}

/** 解析 jsDelivr 仓库目录地址（例如 .../gh/user/repo@branch/packs/），用于实时读取目录列表 */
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
  const apiDir = dirPath.replace(/\/+$/, '');
  return {
    user: m[1],
    repo: m[2],
    branch: m[3],
    dir: dirPath,
    baseUrl: `https://cdn.jsdelivr.net/gh/${m[1]}/${m[2]}@${m[3]}/${dirPath}`,
    rawBaseUrl: `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}/${dirPath}`,
    apiUrl: `https://data.jsdelivr.com/v1/package/gh/${m[1]}/${m[2]}@${m[3]}/flat`,
    githubApiUrl: `https://api.github.com/repos/${m[1]}/${m[2]}/contents/${apiDir}?ref=${encodeURIComponent(m[3])}`,
    readmeUrl: `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}/README.md`,
  };
}

/** 解析在线滤镜库 README 中的「包 → 作者 / 说明 / 顺序」信息 */
export function parseReadmePackMeta(markdown) {
  const map = {};
  const text = String(markdown || '');
  let order = 0;
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    // 1) 表格行：| 1 | **VSCO1** | VSCO 1 · 经典负片与黑白 | Evan | ...
    const row = line.match(/^\|\s*(\d+)\s*\|\s*(?:\*\*)?([^|*]+?)(?:\*\*)?\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/);
    if (row) {
      const idx = Number(row[1]) || (order + 1);
      const name = row[2].trim();
      const desc = row[3].trim();
      const author = row[4].trim();
      if (name) {
        map[name.toLowerCase()] = { name, description: desc, author, order: idx };
        order = Math.max(order, idx);
      }
      continue;
    }
    // 2) 小节标题：### VSCO1 · ...（18 条 · 38,832 B · 作者：Evan）
    const head = line.match(/^###\s+(.+?)\s+·.*?作者[：:]\s*([^）)\n]+)[）)]?/);
    if (head) {
      const name = head[1].trim();
      const author = head[2].trim();
      const prev = map[name.toLowerCase()] || { name, description: '', order: 0 };
      map[name.toLowerCase()] = { ...prev, author: author || prev.author || '' };
    }
  }
  return map;
}

function buildPackFromFile(parts, fileMeta, readmeMeta) {
  const info = packInfoFor(fileMeta.stem);
  const extra = readmeMeta || {};
  const author = String(extra.author || info.author || '').trim();
  const description = String(extra.description || info.desc || '').trim();
  const title = String(info.title || extra.description || fileMeta.stem).trim();
  const size = Number(fileMeta.size || 0);
  const urls = [];
  if (fileMeta.url) urls.push(fileMeta.url);
  if (fileMeta.fallbackUrl && !urls.includes(fileMeta.fallbackUrl)) urls.push(fileMeta.fallbackUrl);
  if (parts) {
    const cdn = `${parts.baseUrl}${encodeURIComponent(fileMeta.name)}`;
    const rawFile = `${parts.rawBaseUrl}${encodeURIComponent(fileMeta.name)}`;
    if (!urls.includes(cdn)) urls.push(cdn);
    if (!urls.includes(rawFile)) urls.push(rawFile);
  }
  return {
    name: fileMeta.stem,
    title,
    description: description || (size ? `ZVLOOK01 滤镜包 · ${Math.round(size / 1024)} KB` : 'ZVLOOK01 滤镜包'),
    author,
    file: urls[0],
    url: urls[0],
    urls,
    size,
    sha256: '',
    tags: Array.isArray(info.tags) ? info.tags : [],
  };
}

function sortPacks(packs, readmeMap) {
  packs.sort((a, b) => {
    const ma = readmeMap && readmeMap[a.name.toLowerCase()];
    const mb = readmeMap && readmeMap[b.name.toLowerCase()];
    const oa = ma && ma.order ? ma.order : 9999;
    const ob = mb && mb.order ? mb.order : 9999;
    if (oa !== ob) return oa - ob;
    return a.name.localeCompare(b.name, 'en', { numeric: true });
  });
}

/** 把 GitHub Contents API 的目录列表转换成 App 的滤镜库 manifest（实时读取 packs/*.bin） */
export function manifestFromGitHubContents(parts, entries, readmeText = '') {
  const readmeMap = parseReadmePackMeta(readmeText);
  const files = Array.isArray(entries) ? entries : [];
  const packs = [];
  for (const f of files) {
    if (!f || (f.type && f.type !== 'file')) continue;
    const name = String(f.name || '');
    if (!/\.bin$/i.test(name)) continue;
    const stem = name.replace(/\.bin$/i, '');
    if (!stem || packs.some((p) => p.name === stem)) continue;
    const meta = readmeMap[stem.toLowerCase()];
    packs.push(buildPackFromFile(parts, {
      name,
      stem,
      size: f.size,
      url: parts ? `${parts.baseUrl}${encodeURIComponent(name)}` : (f.download_url || ''),
      fallbackUrl: f.download_url || (parts ? `${parts.rawBaseUrl}${encodeURIComponent(name)}` : ''),
    }, meta));
  }
  sortPacks(packs, readmeMap);
  if (!packs.length) throw new Error('目录里没有 .bin 滤镜包');
  return { name: '在线滤镜库', description: '', packs };
}

/** 把 jsDelivr flat 文件列表转换成 App 的滤镜库 manifest（仅取目录下的 .bin；GitHub API 不可用时兜底） */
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
    packs.push(buildPackFromFile(parts, {
      name: rel,
      stem,
      size: f.size,
      url: `${parts.baseUrl}${encodeURIComponent(rel)}`,
    }, null));
  }
  sortPacks(packs, null);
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
    // .json 直链原样请求；目录（如 .../packs/）先尝试目录下 index.json，再实时读取 GitHub 目录 / jsDelivr 兜底。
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
        `${parts.rawBaseUrl}index.json`,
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
    const urls = Array.isArray(obj.urls)
      ? obj.urls.map((x) => { try { return new URL(String(x), indexUrl).href; } catch (_) { return ''; } }).filter(Boolean)
      : [];
    if (!urls.includes(url)) urls.unshift(url);
    packs.push({
      name,
      title: String(obj.title || obj.displayName || obj.name || stemOf(file)),
      description: String(obj.description || obj.desc || ''),
      author: String(obj.author || ''),
      file,
      url,
      urls,
      size: Number(obj.size || 0),
      sha256: String(obj.sha256 || '').toLowerCase(),
      tags,
      cover: obj.cover ? new URL(String(obj.cover), indexUrl).href : '',
    });
  }
  if (!packs.length) throw new Error('index.json 的 packs 为空');
  return { title, description, packs };
}

async function readGithubReadme(parts) {
  try {
    const url = `${parts.readmeUrl}?t=${Date.now()}`;
    const resp = await httpRequest({
      method: 'GET', url,
      timeoutMs: Math.min(LutConfig.library.timeoutMs, 8000),
    });
    return resp && resp.ok ? String(resp.text || '') : '';
  } catch (_) {
    return '';
  }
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
  // jsDelivr packs 目录（无 index.json）：优先实时读取 GitHub Contents API 目录，作者/说明解析自 README
  const parts = jsdelivrDirParts(rawInput);
  if (parts) {
    try {
      const resp = await httpRequest({
        method: 'GET', url: `${parts.githubApiUrl}&t=${Date.now()}`,
        timeoutMs: LutConfig.library.timeoutMs,
      });
      if (!resp.ok) throw new Error(resp.error || `HTTP ${resp.status}`);
      const data = JSON.parse(resp.text);
      const readme = await readGithubReadme(parts);
      const manifest = manifestFromGitHubContents(parts, data, readme);
      const normalized = normalizeManifest(manifest, parts.baseUrl);
      return { indexUrl: parts.githubApiUrl, ...normalized };
    } catch (e) {
      lastError = `${lastError || 'index.json 不存在'}；GitHub 实时目录失败：${e.message || e}`;
    }
    // 兜底：jsDelivr data API（可能缓存滞后，但可显示已索引的包）
    try {
      const resp = await httpRequest({ method: 'GET', url: `${parts.apiUrl}?t=${Date.now()}`, timeoutMs: LutConfig.library.timeoutMs });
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
  const urls = [];
  for (const raw of [...(Array.isArray(pack.urls) ? pack.urls : []), pack.url]) {
    const u = String(raw || '').trim();
    if (u && !urls.includes(u)) urls.push(u);
  }
  if (!urls.length) throw new Error('下载地址为空');
  let lastErr = null;
  for (const url of urls) {
    try {
      const resp = await httpRequest({
        method: 'GET',
        url,
        timeoutMs: Math.max(LutConfig.library.timeoutMs, 30000),
      });
      if (!resp.ok) throw new Error(resp.error || `HTTP ${resp.status}`);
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
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`下载失败：${(lastErr && (lastErr.message || lastErr)) || '所有地址均失败'}`);
}
