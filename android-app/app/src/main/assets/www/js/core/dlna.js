// DLNA 传图客户端（参考 kalicyh/ImagingEdge-Next 与旧 a7c-dlna-web）
// 协议：优先 DmsDescPush.xml + XPushList(X_TransferStart/X_GetContentList)，
// 回退 dd.xml/DmsDesc.xml + ContentDirectory Browse；RAW 走 /ORG_<stem>.ARW?!<oid>!... 规则。
// 缩略图用小请求经原生桥取回转 dataURL；原图/RAW 走 bridge.downloadUrl 流式下载。
import { LutConfig } from '../config.js';
import { httpRequest, downloadUrl, hasNativeBridge } from './bridge.js';
import { bytesToBase64 } from './bytes.js';
import { logInfo, logWarn, logError, logDebug } from './logger.js';

const UA = 'ImagingEdge4Linux';
const RAW_PROTO = 'http-get:*:image/jpeg:DLNA.ORG_PN=NONE';
const SKIP_EXT = new Set(['MP4', 'MOV', 'MTS', 'M2TS', 'AVCHD', 'MPG', 'MPEG']);
const TRANSFER_STORAGE = 'a7clut.transfer.v1';
const RECORDS_STORAGE = 'a7clut.downloadRecords.v1';
const MAX_RECORDS = 120;

function cfg() {
  const t = (LutConfig.transfer || {});
  return {
    ip: t.defaultIp || '192.168.122.1',
    port: Number(t.defaultPort || 64321),
    timeoutMs: Number(t.timeoutMs || 15000),
    pageCount: Number(t.browsePageCount || 100),
    maxItems: Number(t.maxItems || 1200),
    thumbConcurrency: Number(t.thumbConcurrency || 6),
    pageSize: Number(t.pageSize || 120),
  };
}

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : fallback;
  } catch (_) {
    return fallback;
  }
}

function saveJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {}
}

function readTransferConfig() {
  const base = cfg();
  const saved = loadJson(TRANSFER_STORAGE, {});
  return {
    ip: String(saved.ip || base.ip).trim() || base.ip,
    port: Number(saved.port || base.port) || base.port,
    configured: !!(saved.ip || saved.port),
  };
}

function emitTransfer(reason = 'update') {
  if (typeof document === 'undefined') return;
  try {
    document.dispatchEvent(new CustomEvent('a7clut:transfer', { detail: { reason } }));
  } catch (_) {}
}

// 模块级会话状态（跨二级页面保持）
export const transferState = {
  connected: false,
  connecting: false,
  busyText: '',
  items: [],
  selected: new Set(),
  thumbCache: new Map(),
  thumbQueue: [],
  thumbActive: 0,
  view: { date: 'all', query: '', format: 'raw', limit: 120 },
  downloads: [],
  downloadActive: false,
  lastError: '',
  pushMode: false,
  controlUrl: '',
  baseUrl: '',
  loadedAt: 0,
};

export function getTransferConfig() {
  return readTransferConfig();
}

export function saveTransferConfig({ ip, port } = {}) {
  const cur = readTransferConfig();
  const next = {
    ip: String(ip !== undefined ? ip : cur.ip).trim() || cfg().ip,
    port: Number(port !== undefined ? port : cur.port) || cfg().port,
  };
  saveJson(TRANSFER_STORAGE, next);
  logInfo('dlna', 'config.save', `${next.ip}:${next.port}`);
  emitTransfer('config');
  return next;
}

export function getDownloadRecords() {
  const rec = loadJson(RECORDS_STORAGE, { items: [] });
  return Array.isArray(rec.items) ? rec.items : [];
}

export function clearDownloadRecords() {
  saveJson(RECORDS_STORAGE, { items: [] });
  logInfo('dlna', 'records.clear', '');
  emitTransfer('records');
}

export function saveDownloadRecords(items) {
  const list = Array.isArray(items) ? items.slice(0, MAX_RECORDS) : [];
  saveJson(RECORDS_STORAGE, { items: list });
  emitTransfer('records');
  return list;
}

/** 用手机「下载/A7CLUT」里的实际文件补齐/更新记录（同名以实际文件为准）。 */
export function mergeNativeDownloadFiles(files) {
  if (!Array.isArray(files)) return getDownloadRecords();
  const recs = getDownloadRecords();
  const byName = new Map(recs.map((r) => [String(r.fileName || '').toLowerCase(), r]));
  const seen = new Set();
  for (const f of files) {
    const name = String((f && f.name) || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    seen.add(key);
    const ext = (name.match(/\.([a-z0-9]+)$/i) || [])[1] || '';
    const fmt = ext.toUpperCase() === 'ARW' ? 'raw' : 'jpg';
    const prev = byName.get(key) || {};
    byName.set(key, {
      ...prev,
      fileName: name,
      fmt,
      bytes: Number(f.size || prev.bytes || 0),
      time: Number(f.time || prev.time || 0),
      path: f.path || prev.path || `下载/A7CLUT/${name}`,
      stem: prev.stem || name.replace(/\.[a-z0-9]+$/i, ''),
    });
  }
  // 只保留「实际存在的文件」+「刚下载尚未被媒体库索引的记录」；已消失的旧记录移除
  const merged = Array.from(byName.values())
    .filter((r) => seen.has(String(r.fileName || '').toLowerCase()) || Date.now() - Number(r.time || 0) < 2 * 60 * 1000)
    .sort((a, b) => Number(b.time || 0) - Number(a.time || 0))
    .slice(0, MAX_RECORDS);
  saveJson(RECORDS_STORAGE, { items: merged });
  emitTransfer('records');
  return merged;
}

export function removeDownloadRecord(fileName) {
  const name = String(fileName || '').toLowerCase();
  const list = getDownloadRecords().filter((r) => String(r.fileName || '').toLowerCase() !== name);
  saveJson(RECORDS_STORAGE, { items: list });
  emitTransfer('records');
  return list;
}

function pushDownloadRecord(rec) {
  const list = getDownloadRecords();
  list.unshift(rec);
  if (list.length > MAX_RECORDS) list.length = MAX_RECORDS;
  saveJson(RECORDS_STORAGE, { items: list });
  emitTransfer('records');
}

export function resetTransferSession() {
  transferState.connected = false;
  transferState.connecting = false;
  transferState.busyText = '';
  transferState.items = [];
  transferState.selected.clear();
  transferState.thumbCache.clear();
  transferState.thumbQueue = [];
  transferState.thumbActive = 0;
  transferState.downloads = [];
  transferState.downloadActive = false;
  transferState.lastError = '';
  transferState.pushMode = false;
  transferState.controlUrl = '';
  transferState.baseUrl = '';
  transferState.loadedAt = 0;
}

// ---------------------------------------------------------------------------
// XML helpers
// ---------------------------------------------------------------------------
function localName(el) {
  return String(el.localName || el.nodeName || '').replace(/^.*:/, '');
}

function elementsByLocal(root, name) {
  const out = [];
  if (!root || !root.getElementsByTagName) return out;
  const all = root.getElementsByTagName('*');
  for (let i = 0; i < all.length; i += 1) {
    if (localName(all[i]) === name) out.push(all[i]);
  }
  return out;
}

function firstByLocal(root, name) {
  if (!root) return null;
  if (root.nodeType === 1 && localName(root) === name) return root;
  if (root.getElementsByTagName) {
    const list = elementsByLocal(root, name);
    if (list.length) return list[0];
  }
  return null;
}

function textOf(el, name) {
  const node = firstByLocal(el, name);
  return node ? String(node.textContent || '').trim() : '';
}

function parseXml(text) {
  if (typeof DOMParser === 'undefined') throw new Error('当前环境不支持 XML 解析');
  const doc = new DOMParser().parseFromString(String(text || ''), 'text/xml');
  const err = doc.getElementsByTagName('parsererror');
  if (err && err.length) {
    // 有些返回带 BOM / 前后空白，再尝试裁剪一次
    const trimmed = String(text || '').trim();
    const doc2 = new DOMParser().parseFromString(trimmed, 'text/xml');
    if (doc2.getElementsByTagName('parsererror').length) throw new Error('相机返回的 XML 无法解析');
    return doc2;
  }
  return doc;
}

// 解析 SOAP 中或直接的 DIDL-Lite，返回 {containers, items}
function stripXmlDecl(s) {
  return String(s || '').replace(/^\uFEFF/, '').trim().replace(/^<\?xml[^>]*\?>\s*/i, '');
}

export function parseDidl(xmlText) {
  const cleaned = stripXmlDecl(xmlText);
  let doc;
  try {
    doc = parseXml(cleaned);
  } catch (e) {
    // 有时响应内容是纯 DIDL 片段，无根节点；包一层再试
    doc = parseXml(`<root>${cleaned}</root>`);
  }
  let source = doc;
  const directDidl = elementsByLocal(doc, 'DIDL-Lite');
  const directItems = elementsByLocal(doc, 'item');
  if (!directDidl.length && !directItems.length) {
    const resEl = firstByLocal(doc, 'Result');
    if (resEl) {
      const inner = stripXmlDecl(resEl.textContent || '');
      if (inner && inner.includes('<')) {
        try { source = parseXml(inner); } catch (e) { logWarn('dlna', 'didl.inner_parse', e.message); }
      }
    }
  }
  const containers = elementsByLocal(source, 'container').map((c) => ({
    id: c.getAttribute('id') || '',
    title: textOf(c, 'title'),
    date: textOf(c, 'date'),
    childCount: Number(c.getAttribute('childCount') || 0) || 0,
  }));
  const items = elementsByLocal(source, 'item').map((it) => {
    const id = it.getAttribute('id') || '';
    const title = textOf(it, 'title');
    const date = textOf(it, 'date');
    const res = elementsByLocal(it, 'res').map((r) => ({
      url: String(r.textContent || '').trim(),
      protocolInfo: r.getAttribute('protocolInfo') || '',
      resolution: r.getAttribute('resolution') || '',
      size: Number(r.getAttribute('size') || 0) || 0,
    })).filter((r) => r.url);
    return { id, title, date, res };
  }).filter((it) => it.id && it.title);
  return { containers, items };
}

export function parseSoapEnvelope(xmlText) {
  const doc = parseXml(xmlText);
  const resEl = firstByLocal(doc, 'Result');
  const numEl = firstByLocal(doc, 'NumberReturned');
  const totalEl = firstByLocal(doc, 'TotalMatches');
  return {
    resultXml: resEl ? String(resEl.textContent || '') : '',
    numberReturned: Number(numEl ? numEl.textContent : 0) || 0,
    totalMatches: Number(totalEl ? totalEl.textContent : 0) || 0,
  };
}

// ---------------------------------------------------------------------------
// URL helpers
// ---------------------------------------------------------------------------
export function encodeDlnaProto(proto) {
  return encodeURIComponent(proto)
    .replace(/-/g, '%2d')
    .replace(/\*/g, '%2a')
    .replace(/:/g, '%3a');
}

function stripPrefixName(pathOrName) {
  let s = String(pathOrName || '').split('?')[0].split('/').pop() || '';
  s = s.replace(/^(ORG|SM|LRG|TN|MED)_/i, '');
  s = s.replace(/\.(jpe?g|arw|png|mp4|mov|mts)$/i, '');
  return s;
}

function fileStem(title) {
  const t = String(title || '').trim();
  const cleaned = t.replace(/\.(jpe?g|arw|png)$/i, '');
  return cleaned || stripPrefixName(t);
}

function fileExt(title) {
  const m = String(title || '').match(/\.([a-z0-9]+)$/i);
  return m ? m[1].toUpperCase() : '';
}

function classifyRes(resUrl, protocolInfo = '', resolution = '') {
  const url = String(resUrl || '');
  const base = (url.split('?')[0].split('/').pop() || '').toUpperCase();
  const proto = String(protocolInfo || '').toUpperCase();
  if (proto.includes('MPEG') || proto.includes('VIDEO')) return 'video';
  if (proto.includes('JPEG_TN') || base.startsWith('TN_')) return 'tn';
  if (proto.includes('JPEG_SM') || base.startsWith('SM_')) return 'sm';
  if (proto.includes('JPEG_LRG') || proto.includes('JPEG_MED') || base.startsWith('LRG_') || base.startsWith('MED_')) return 'lrg';
  if (base.startsWith('ORG_')) return 'org';
  if (resolution) {
    const w = Number(String(resolution).split('x')[0] || 0);
    if (w >= 2000) return 'lrg';
    if (w >= 640) return 'sm';
    if (w > 0) return 'tn';
  }
  return 'other';
}

// 旧网页 dlna_web.py / ImagingEdge-Next 验证过的 ORG 原始文件 URL 规则
export function makeOrgUrl(resUrl, title, ext) {
  try {
    const u = new URL(resUrl);
    const decodedQuery = decodeURIComponent(u.search || '').replace(/^\?/, '');
    const parts = decodedQuery.split('!');
    const oid = parts.length > 1 ? parts[1] : '';
    if (!oid) return '';
    let stem = stripPrefixName(u.pathname.split('?')[0]);
    if (!stem) stem = fileStem(title);
    if (!stem) return '';
    const query = `%21${oid}%21${encodeDlnaProto(RAW_PROTO)}%21%21%21%21%21`;
    return `${u.origin}/ORG_${encodeURIComponent(stem)}.${ext}?${query}`;
  } catch (_) {
    return '';
  }
}

// ---------------------------------------------------------------------------
// HTTP / SOAP
// ---------------------------------------------------------------------------
function baseUrl() {
  const c = readTransferConfig();
  return `http://${c.ip}:${c.port}`;
}

async function getText(url) {
  const r = await httpRequest({ method: 'GET', url, headers: { 'User-Agent': UA }, timeoutMs: cfg().timeoutMs });
  return r;
}

function soapEnvelope(service, action, innerXml) {
  return '<?xml version="1.0" encoding="utf-8"?>' +
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
    `<s:Body><u:${action} xmlns:u="urn:schemas-sony-com:service:${service}:1">${innerXml || ''}</u:${action}></s:Body></s:Envelope>`;
}

function soapEnvelopeUpnp(action, innerXml) {
  return '<?xml version="1.0" encoding="utf-8"?>' +
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
    `<s:Body><u:${action} xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1">${innerXml || ''}</u:${action}></s:Body></s:Envelope>`;
}

async function postSoap(url, soapActionHeader, envelope) {
  const r = await httpRequest({
    method: 'POST',
    url,
    headers: {
      'Content-Type': 'text/xml; charset="utf-8"',
      'SOAPACTION': `"${soapActionHeader}"`,
      'User-Agent': UA,
    },
    body: envelope,
    timeoutMs: cfg().timeoutMs,
  });
  return r;
}

async function discover() {
  const base = baseUrl();
  const probes = [
    { path: '/DmsDescPush.xml', push: true },
    { path: '/dd.xml', push: false },
    { path: '/DmsDesc.xml', push: false },
  ];
  let lastErr = '';
  for (const p of probes) {
    try {
      const r = await getText(base + p.path);
      if (r.ok && r.text && r.text.includes('<')) {
        logInfo('dlna', 'discover', `${p.path} OK (${r.status})`);
        return { base, pushMode: p.push, descText: r.text };
      }
      lastErr = r.error || `HTTP ${r.status}`;
      logWarn('dlna', 'discover.miss', `${p.path} → ${lastErr}`);
    } catch (e) {
      lastErr = e.message || String(e);
    }
  }
  throw new Error(`无法连接相机 DLNA 服务（${base}）：${lastErr || '无响应'}。请确认手机已连接相机热点，且相机停在「发送到智能手机 → 在智能手机上选择」。`);
}

async function transferStart(base) {
  try {
    const r = await postSoap(
      `${base}/upnp/control/XPushList`,
      'urn:schemas-sony-com:service:XPushList:1#X_TransferStart',
      soapEnvelope('XPushList', 'X_TransferStart', ''),
    );
    if (r.ok) {
      logInfo('dlna', 'X_TransferStart', `OK ${r.status}`);
    } else {
      logWarn('dlna', 'X_TransferStart', `失败 ${r.status} ${r.error || ''}`);
    }
    return r.ok;
  } catch (e) {
    logWarn('dlna', 'X_TransferStart', e.message);
    return false;
  }
}

async function transferEnd(base) {
  try {
    const r = await postSoap(
      `${base}/upnp/control/XPushList`,
      'urn:schemas-sony-com:service:XPushList:1#X_TransferEnd',
      soapEnvelope('XPushList', 'X_TransferEnd', '<ErrCode>0</ErrCode>'),
    );
    logInfo('dlna', 'X_TransferEnd', `${r.ok ? 'OK' : '失败'} ${r.status || ''}`);
  } catch (e) {
    logWarn('dlna', 'X_TransferEnd', e.message);
  }
}

async function xGetContentList(base, containerId, startIndex = 0, requestCount = 100) {
  const inner = `<ContainerID>${escapeXml(containerId)}</ContainerID><StartIndex>${startIndex}</StartIndex><RequestCount>${requestCount}</RequestCount>`;
  const r = await postSoap(
    `${base}/upnp/control/XPushList`,
    'urn:schemas-sony-com:service:XPushList:1#X_GetContentList',
    soapEnvelope('XPushList', 'X_GetContentList', inner),
  );
  if (!r.ok) throw new Error(`XPushList ${r.status || 0} ${r.error || ''}`.trim());
  return parseDidl(r.text);
}

async function contentDirectoryBrowse(base, controlPath, containerId, startIndex = 0, requestCount = 100) {
  const inner = `<ObjectID>${escapeXml(containerId)}</ObjectID><BrowseFlag>BrowseDirectChildren</BrowseFlag>` +
    `<Filter>*</Filter><StartingIndex>${startIndex}</StartingIndex><RequestedCount>${requestCount}</RequestedCount><SortCriteria></SortCriteria>`;
  const r = await postSoap(
    `${base}${controlPath}`,
    'urn:schemas-upnp-org:service:ContentDirectory:1#Browse',
    soapEnvelopeUpnp('Browse', inner),
  );
  if (!r.ok) throw new Error(`ContentDirectory ${r.status || 0} ${r.error || ''}`.trim());
  return parseSoapEnvelope(r.text);
}

function escapeXml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function controlPathFromDesc(descText) {
  try {
    const doc = parseXml(descText);
    const svcs = elementsByLocal(doc, 'service');
    for (const s of svcs) {
      const st = textOf(s, 'serviceType');
      if (st.includes('ContentDirectory')) {
        const cu = textOf(s, 'controlURL');
        if (cu) return cu.startsWith('/') ? cu : `/${cu}`;
      }
    }
  } catch (_) {}
  return '/upnp/control/ContentDirectory';
}

// ---------------------------------------------------------------------------
// 浏览相册
// ---------------------------------------------------------------------------
function isDateContainer(title) {
  return /^\d{4}[-_/]\d{2}[-_/]\d{2}$/.test(String(title || '').trim());
}

async function browseViaPush(base, onProgress, onItems) {
  const page = cfg().pageCount;
  const max = cfg().maxItems;
  const roots = ['PushRoot', 'PhotoRoot', '0'];
  let lastErr = '';
  for (const root of roots) {
    const all = [];
    const visited = new Set();
    let start = 0;
    let okAny = false;
    try {
      for (let guard = 0; guard < 60 && all.length < max; guard += 1) {
        const pageRes = await xGetContentList(base, root, start, page);
        okAny = true;
        const received = pageRes.containers.length + pageRes.items.length;
        for (const c of pageRes.containers) {
          if (all.length >= max) break;
          all.push({ ...c, type: 'container', dateContext: isDateContainer(c.title) ? c.title.replace(/_/g, '-').replace(/\//g, '-') : '' });
        }
        for (const it of pageRes.items) {
          if (all.length >= max) break;
          all.push({ ...it, type: 'item', dateContext: '' });
        }
        if (onProgress) onProgress(`已读取 ${all.length} 条…`);
        if (received < page || received === 0) break;
        start += received;
      }
      // XPushList 根如果返回子目录，继续递归展开（带日期上下文）；每读到一页就先交给界面显示
      const expanded = [];
      const dirs = all.filter((x) => x.type === 'container');
      const leafItems = all.filter((x) => x.type === 'item');
      expanded.push(...leafItems);
      if (leafItems.length && onItems) onItems(expanded.slice());
      let expandedCalls = 0;
      const walk = async (dir, dateCtx, depth) => {
        if (depth > 3 || expanded.length >= max) return;
        if (dir.id && visited.has(dir.id)) return;
        if (dir.id) visited.add(dir.id);
        let st = 0;
        for (let g = 0; g < 30 && expanded.length < max; g += 1) {
          const r = await xGetContentList(base, dir.id, st, page);
          expandedCalls += 1;
          if (expandedCalls > 60) return;
          const got = r.containers.length + r.items.length;
          const ctx = dir.dateContext || dateCtx || '';
          let added = 0;
          for (const it of r.items) {
            const dt = (it.date || '').slice(0, 10);
            expanded.push({ ...it, type: 'item', dateContext: /^\d{4}-\d{2}-\d{2}$/.test(dt) ? dt : ctx });
            added += 1;
            if (expanded.length >= max) break;
          }
          if (added && onItems) onItems(expanded.slice());
          for (const c of r.containers) {
            if (expanded.length >= max) break;
            await walk({ ...c, dateContext: isDateContainer(c.title) ? c.title.replace(/_/g, '-').replace(/\//g, '-') : ctx }, ctx, depth + 1);
          }
          if (got < page || got === 0) break;
          st += got;
        }
      };
      for (const d of dirs) {
        await walk(d, d.dateContext, 1);
        if (expanded.length >= max) break;
      }
      if (onProgress) onProgress(`已读取 ${expanded.length} 张…`);
      if (expanded.length) {
        logInfo('dlna', 'browse.push', `root=${root} items=${expanded.length}`);
        return expanded;
      }
      if (okAny && !all.length) logWarn('dlna', 'browse.push.empty', `root=${root}`);
    } catch (e) {
      // 已经读到部分照片时先保留，后面不再重试其它 root（避免界面列表重复/跳变）
      if (all.some((x) => x.type === 'item') && onItems) {
        const partial = all.filter((x) => x.type === 'item');
        onItems(partial);
      }
      if (all.length && onProgress) onProgress(`部分读取成功（${all.length} 条），继续…`);
      lastErr = e.message || String(e);
      logWarn('dlna', 'browse.push.fail', `root=${root} ${lastErr}`);
    }
  }
  const err = new Error(`XPushList 读取失败：${lastErr || '没有返回照片'}`);
  err.code = 'push_empty';
  throw err;
}

async function browseViaContentDirectory(base, controlPath, onProgress, onItems) {
  const page = cfg().pageCount;
  const max = cfg().maxItems;
  const rawItems = [];
  const visited = new Set();
  let calls = 0;
  const walk = async (containerId, dateCtx, depth) => {
    if (visited.has(containerId) || calls > 80 || rawItems.length >= max) return;
    visited.add(containerId);
    if (depth > 6) return;
    let start = 0;
    for (let g = 0; g < 60 && rawItems.length < max; g += 1) {
      const resp = await contentDirectoryBrowse(base, controlPath, containerId, start, page);
      calls += 1;
      const parsed = parseDidl(resp.resultXml || '');
      const got = parsed.containers.length + parsed.items.length;
      const ctx = isDateContainer(containerId) ? '' : dateCtx;
      let added = 0;
      for (const it of parsed.items) {
        const dt = (it.date || '').slice(0, 10);
        rawItems.push({ ...it, dateContext: /^\d{4}-\d{2}-\d{2}$/.test(dt) ? dt : ctx });
        added += 1;
        if (rawItems.length >= max) break;
      }
      if (added && onItems) onItems(rawItems.slice());
      for (const c of parsed.containers) {
        if (rawItems.length >= max) break;
        const nextCtx = isDateContainer(c.title) ? c.title.replace(/_/g, '-').replace(/\//g, '-') : ctx;
        await walk(c.id, nextCtx, depth + 1);
      }
      if (onProgress && (g % 2 === 0)) onProgress(`已读取 ${rawItems.length} 张…`);
      if (resp.numberReturned > 0) {
        if (start + resp.numberReturned >= resp.totalMatches) break;
        start += resp.numberReturned;
      } else if (got < page || got === 0) {
        break;
      } else {
        start += got;
      }
    }
  };
  await walk('0', '', 0);
  logInfo('dlna', 'browse.cd', `items=${rawItems.length} containers=${visited.size} calls=${calls}`);
  return rawItems;
}

// 把相机条目整理/合并为界面照片：同 stem 的 JPG + ARW 合并成一张卡片
function normalizeItems(rawItems) {
  const byStem = new Map();
  for (const it of rawItems) {
    const title = String(it.title || '').trim();
    if (!title) continue;
    const ext = fileExt(title);
    if (SKIP_EXT.has(ext)) continue;
    if (!['', 'JPG', 'JPEG', 'ARW', 'PNG'].includes(ext)) continue;
    const stem = fileStem(title);
    if (!stem) continue;
    const key = stem.toUpperCase();
    let g = byStem.get(key);
    if (!g) {
      g = { stem, key, titles: [], entries: [], date: '' };
      byStem.set(key, g);
    }
    const date = (it.date || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) g.date = date;
    else if (!g.date && it.dateContext) g.date = it.dateContext;
    g.entries.push({ ...it, ext });
  }
  const result = [];
  for (const g of byStem.values()) {
    let hasRaw = false;
    let hasJpg = false;
    let rawUrl = '';
    let jpgOrgUrl = '';
    let jpgPreviewUrl = '';
    let thumbUrl = '';
    let thumbSize = Infinity;
    let jpgSizeHint = 0;
    let rawSizeHint = 0;
    const sizes = [];
    for (const e of g.entries) {
      const isRawEntry = e.ext === 'ARW';
      const resList = e.res || [];
      const clsMap = {};
      for (const r of resList) {
        const k = classifyRes(r.url, r.protocolInfo, r.resolution);
        if (k === 'video') continue;
        if (!clsMap[k]) clsMap[k] = r;
        const urlUpper = String(r.url || '').toUpperCase();
        const protoUpper = String(r.protocolInfo || '').toUpperCase();
        if (urlUpper.includes('.ARW') || urlUpper.includes('/ORG_') && urlUpper.includes('.ARW') || protoUpper.includes('.ARW')) {
          // 标了 ARW 的资源：原图入口
          hasRaw = true;
        }
      }
      const previewRes = clsMap.sm || clsMap.lrg || clsMap.tn || clsMap.other || (resList.find((r) => classifyRes(r.url, r.protocolInfo, r.resolution) !== 'video'));
      const tnRes = clsMap.tn || clsMap.sm || previewRes;
      if (tnRes && tnRes.url) {
        const score = clsMap.tn ? 1 : clsMap.sm ? 2 : 3;
        if (score < thumbSize) {
          thumbSize = score;
          thumbUrl = tnRes.url;
        }
      }
      if (isRawEntry) {
        hasRaw = true;
        if (!rawUrl && previewRes) {
          rawUrl = makeOrgUrl(previewRes.url, e.title, 'ARW');
          if (!rawUrl) rawUrl = previewRes.url;
        }
        if (previewRes && previewRes.size) rawSizeHint = Math.max(rawSizeHint, previewRes.size);
        g.titles.push(e.title);
      } else {
        hasJpg = true;
        if (previewRes) {
          if (!jpgOrgUrl) jpgOrgUrl = makeOrgUrl(previewRes.url, e.title, 'JPG') || '';
          if (!jpgPreviewUrl) jpgPreviewUrl = previewRes.url;
          if (clsMap.org && clsMap.org.url && !jpgOrgUrl) jpgOrgUrl = clsMap.org.url;
          if (clsMap.lrg && clsMap.lrg.size) jpgSizeHint = Math.max(jpgSizeHint, clsMap.lrg.size);
          if (previewRes.size) jpgSizeHint = Math.max(jpgSizeHint, previewRes.size);
        }
        // 若旧 DLNA 把 ARW 资源挂在 JPG item 下（has_arw 情况）
        const rawRes = resList.find((r) => {
          const u = String(r.url || '').toUpperCase();
          const p = String(r.protocolInfo || '').toUpperCase();
          return u.includes('.ARW') || p.includes('.ARW');
        });
        if (rawRes) {
          hasRaw = true;
          if (!rawUrl) rawUrl = makeOrgUrl(rawRes.url, e.title, 'ARW') || rawRes.url;
        }
        g.titles.push(e.title);
      }
      for (const r of resList) {
        if (r.size) sizes.push(r.size);
      }
    }
    // 只要标题是 .ARW 但没资源，也尽量用其他条目的 preview 生成 rawUrl
    if (hasRaw && !rawUrl) {
      const firstPreview = g.entries.map((e) => (e.res || [])[0]).find(Boolean);
      if (firstPreview) rawUrl = makeOrgUrl(firstPreview.url, g.titles[0] || g.stem, 'ARW') || '';
    }
    // 相机在部分拍摄/传输模式下可能只列出 JPG 条目，但 ORG RAW 通道仍可通过同一条目的对象 id 合成。
    // 只要能从任一预览资源合成 ORG 地址，就显示 RAW 按钮（真没有 RAW 时下载会返回 404，不会生成假文件）。
    let rawDerived = false;
    if (!rawUrl) {
      const anyRes = g.entries.flatMap((e) => e.res || []).find((r) => r && r.url && classifyRes(r.url, r.protocolInfo, r.resolution) !== 'video');
      if (anyRes) {
        const derived = makeOrgUrl(anyRes.url, g.titles[0] || g.stem, 'ARW');
        if (derived) {
          rawUrl = derived;
          hasRaw = true;
          rawDerived = true;
        }
      }
    }
    if (!hasJpg && !hasRaw) {
      // 未知图片扩展：至少作为 JPG 预览可下载
      hasJpg = true;
    }
    if (!jpgPreviewUrl && !jpgOrgUrl) {
      const firstRes = g.entries.flatMap((e) => e.res || []).find((r) => classifyRes(r.url, r.protocolInfo, r.resolution) !== 'video');
      if (firstRes) {
        jpgPreviewUrl = firstRes.url;
        jpgOrgUrl = makeOrgUrl(firstRes.url, g.titles[0] || g.stem, 'JPG') || '';
      }
    }
    if (!thumbUrl) thumbUrl = jpgPreviewUrl || rawUrl || '';
    const isRawName = g.titles.some((t) => /\.ARW$/i.test(t));
    const jpgEntry = g.entries.find((e) => e.ext !== 'ARW');
    const name = jpgEntry ? jpgEntry.title : (g.titles[0] || `${g.stem}.ARW`);
    const item = {
      id: g.key,
      key: g.key,
      stem: g.stem,
      name,
      date: g.date || '未知日期',
      hasRaw: !!hasRaw && !!rawUrl,
      hasJpg: !!jpgPreviewUrl || !!jpgOrgUrl,
      rawUrl,
      jpgUrl: jpgOrgUrl || jpgPreviewUrl,
      jpgPreviewUrl: jpgPreviewUrl || jpgOrgUrl,
      jpgOrgUrl,
      thumbUrl,
      jpgSizeHint,
      rawSizeHint,
      isRawName,
      rawDerived,
      titles: g.titles,
    };
    // 若只拿到了 ARW item 且没有独立 JPG 条目，仍显示 JPG 下载按钮（部分机型 ORG JPG 可回退预览）
    if (!item.hasJpg && item.jpgPreviewUrl) item.hasJpg = true;
    if (item.hasJpg || item.hasRaw) result.push(item);
  }
  // 默认最新日期在前；同日期按文件名倒序（DSC 编号大的在前）
  result.sort((a, b) => {
    const da = a.date === '未知日期' ? '' : a.date;
    const db = b.date === '未知日期' ? '' : b.date;
    if (da !== db) return db.localeCompare(da);
    return String(b.stem).localeCompare(String(a.stem), 'en', { numeric: true });
  });
  return result;
}

export function getDates(items = transferState.items) {
  const set = new Set();
  for (const it of items) if (it.date && it.date !== '未知日期') set.add(it.date);
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export function filteredTransferItems() {
  const { date, query, limit } = transferState.view;
  const q = String(query || '').trim().toLowerCase();
  const out = transferState.items.filter((it) => {
    if (date && date !== 'all' && it.date !== date) return false;
    if (q) {
      const hay = `${it.stem} ${it.name} ${it.titles.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  return { list: out.slice(0, limit), total: out.length, limited: out.length > limit };
}

export async function connectCamera() {
  if (transferState.connecting) return false;
  transferState.connecting = true;
  transferState.lastError = '';
  transferState.busyText = '正在连接相机…';
  transferState.items = [];
  transferState.connected = false;
  transferState.loadedAt = 0;
  transferState.selected.clear();
  transferState.thumbCache.clear();
  transferState.thumbQueue = [];
  transferState.thumbActive = 0;
  transferState.view.date = 'all';
  transferState.view.query = '';
  transferState.view.limit = cfg().pageSize;
  emitTransfer('connecting');
  const c = readTransferConfig();
  logInfo('dlna', 'connect.start', `http://${c.ip}:${c.port}`);
  let lastPush = 0;
  let lastPublishedSig = '';
  // 边读边显示：每读到一批照片就重新归并并通知相册，不必等整个相册递归完成
  const publish = (raw, force = false) => {
    const items = normalizeItems(raw);
    logInfo('dlna', 'normalize.raw', `photos=${items.length} raw=${items.filter((x) => x.hasRaw).length} rawDerived=${items.filter((x) => x.rawDerived).length} jpg=${items.filter((x) => x.hasJpg).length}`);
    if (!items.length) return;
    const sig = `${items.length}|${items[0].id}|${items[items.length - 1].id}`;
    if (!force && sig === lastPublishedSig) return;
    lastPublishedSig = sig;
    transferState.items = items;
    if (!transferState.connected) {
      transferState.connected = true;
      transferState.loadedAt = Date.now();
    }
    const now = Date.now();
    if (force || now - lastPush >= 180) {
      lastPush = now;
      emitTransfer('items');
    }
  };
  const onItems = (raw) => {
    publish(raw, false);
    if (transferState.items.length) {
      transferState.busyText = `正在读取相册… 已显示 ${transferState.items.length} 张`;
    }
  };
  const onProgress = (text) => {
    transferState.busyText = text;
    emitTransfer('progress');
  };
  try {
    const disc = await discover();
    transferState.baseUrl = disc.base;
    transferState.pushMode = !!disc.pushMode;
    transferState.controlUrl = controlPathFromDesc(disc.descText);
    if (disc.pushMode) {
      onProgress('正在启动相机传输会话…');
      await transferStart(disc.base);
    }
    let rawItems = [];
    let pushError = null;
    if (disc.pushMode) {
      try {
        onProgress('正在读取相机相册…');
        rawItems = await browseViaPush(disc.base, onProgress, onItems);
      } catch (e) {
        pushError = e;
        logWarn('dlna', 'push.fallback', e.message);
      }
    }
    if (!rawItems.length && !transferState.items.length) {
      onProgress('正在通过 ContentDirectory 读取相册…');
      rawItems = await browseViaContentDirectory(disc.base, transferState.controlUrl, onProgress, onItems);
    }
    if (!rawItems.length && !transferState.items.length) {
      throw new Error(pushError ? `${pushError.message}，ContentDirectory 也没有返回照片` : '相机没有返回照片（请确认相机停在「发送到智能手机 → 在智能手机上选择」）');
    }
    onProgress('正在整理缩略图列表…');
    const items = rawItems.length ? normalizeItems(rawItems) : transferState.items;
    if (!items.length) throw new Error('没有可显示的 JPG/RAW 照片条目');
    transferState.items = items;
    transferState.connected = true;
    transferState.loadedAt = Date.now();
    transferState.busyText = '';
    transferState.connecting = false;
    logInfo('dlna', 'connect.ok', `raw=${rawItems.length} photos=${items.length} dates=${getDates(items).length} pushMode=${disc.pushMode}`);
    emitTransfer('connected');
    return true;
  } catch (e) {
    transferState.connecting = false;
    transferState.busyText = '';
    if (transferState.items.length) {
      // 已经读到一部分照片：保留可浏览内容，只记录告警
      transferState.connected = true;
      transferState.loadedAt = Date.now();
      transferState.lastError = '';
      logWarn('dlna', 'connect.partial', `${e.message || e} · 已保留 ${transferState.items.length} 张`);
      emitTransfer('connected');
      return true;
    }
    transferState.connected = false;
    transferState.lastError = e.message || String(e);
    logError('dlna', 'connect.fail', transferState.lastError);
    emitTransfer('error');
    return false;
  }
}

export async function disconnectCamera() {
  const base = transferState.baseUrl || baseUrl();
  if (transferState.pushMode) {
    try { await transferEnd(base); } catch (_) {}
  }
  logInfo('dlna', 'disconnect', '');
  resetTransferSession();
  emitTransfer('disconnected');
}

// ---------------------------------------------------------------------------
// 缩略图懒加载（经原生桥 -> dataURL）
// ---------------------------------------------------------------------------
export function getCachedThumb(item) {
  return transferState.thumbCache.get(item.id) || '';
}

export function requestThumb(item) {
  if (!item || !item.thumbUrl) return;
  if (transferState.thumbCache.has(item.id)) return;
  if (transferState.thumbQueue.some((x) => x.id === item.id)) return;
  transferState.thumbQueue.push(item);
  pumpThumbQueue();
}

function pumpThumbQueue() {
  const concurrency = cfg().thumbConcurrency;
  while (transferState.thumbActive < concurrency && transferState.thumbQueue.length) {
    const item = transferState.thumbQueue.shift();
    if (transferState.thumbCache.has(item.id)) continue;
    transferState.thumbActive += 1;
    fetchThumb(item)
      .then((dataUrl) => {
        if (dataUrl) transferState.thumbCache.set(item.id, dataUrl);
      })
      .catch((e) => {
        logDebug('dlna', 'thumb.fail', `${item.name} ${e.message || e}`);
      })
      .finally(() => {
        transferState.thumbActive = Math.max(0, transferState.thumbActive - 1);
        emitTransfer('thumb');
        pumpThumbQueue();
      });
  }
}

async function fetchThumb(item) {
  const url = item.thumbUrl;
  if (!url) return '';
  if (!hasNativeBridge()) {
    // 浏览器排版预览：尝试直连（通常会被 CORS 挡，失败就占位）
    try {
      const r = await fetch(url);
      if (!r.ok) return '';
      const buf = await r.arrayBuffer();
      return `data:image/jpeg;base64,${bytesToBase64(new Uint8Array(buf))}`;
    } catch (_) {
      return '';
    }
  }
  const r = await httpRequest({ method: 'GET', url, headers: { 'User-Agent': UA }, timeoutMs: cfg().timeoutMs });
  if (!r.ok || !r.bytes || !r.bytes.length) {
    logDebug('dlna', 'thumb.http', `${item.name} status=${r.status} ${r.error || ''}`);
    return '';
  }
  return `data:image/jpeg;base64,${bytesToBase64(r.bytes)}`;
}

// ---------------------------------------------------------------------------
// 选择 / 下载
// ---------------------------------------------------------------------------
export function toggleSelected(id) {
  if (transferState.selected.has(id)) transferState.selected.delete(id);
  else transferState.selected.add(id);
  emitTransfer('selection');
}

export function setSelected(id, checked) {
  if (checked) transferState.selected.add(id);
  else transferState.selected.delete(id);
  emitTransfer('selection');
}

export function selectAllVisible() {
  const { list } = filteredTransferItems();
  const allSel = list.length && list.every((it) => transferState.selected.has(it.id));
  if (allSel) list.forEach((it) => transferState.selected.delete(it.id));
  else list.forEach((it) => transferState.selected.add(it.id));
  emitTransfer('selection');
  return !allSel;
}

export function clearSelection() {
  transferState.selected.clear();
  emitTransfer('selection');
}

export function setTransferView(patch = {}) {
  Object.assign(transferState.view, patch);
  emitTransfer('view');
}

function sanitizeFileName(name) {
  return String(name || 'photo.arw').replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 120);
}

function uniqueFileName(baseName, existing) {
  if (!existing.has(baseName.toLowerCase())) return baseName;
  const m = baseName.match(/^(.*?)(\.[^.]+)$/);
  const stem = m ? m[1] : baseName;
  const ext = m ? m[2] : '';
  for (let i = 2; i < 500; i += 1) {
    const candidate = `${stem} (${i})${ext}`;
    if (!existing.has(candidate.toLowerCase())) return candidate;
  }
  return `${stem} (${Date.now()})${ext}`;
}

function updateDownloadEntry(dlId, patch) {
  const target = transferState.downloads.find((d) => d.id === dlId);
  if (target) Object.assign(target, patch);
  emitTransfer('download');
}

export async function downloadItem(item, fmt, { dlId = null, silent = false } = {}) {
  if (!item) return { ok: false, error: '未找到照片条目' };
  const id = dlId || `dl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  let entry = transferState.downloads.find((d) => d.id === id);
  if (!entry) {
    entry = {
      id,
      itemId: item.id,
      stem: item.stem,
      fmt,
      fileName: `${item.stem}.${fmt === 'raw' ? 'ARW' : 'JPG'}`,
      status: 'pending',
      got: 0,
      total: 0,
      savedPath: '',
      error: '',
      startedAt: Date.now(),
      endedAt: 0,
    };
    transferState.downloads.unshift(entry);
  }
  if (fmt === 'raw' && !item.hasRaw) {
    updateDownloadEntry(id, { status: 'error', error: '这张没有 RAW 条目', endedAt: Date.now() });
    return { ok: false, error: '这张没有 RAW 条目' };
  }
  let url = fmt === 'raw' ? item.rawUrl : (item.jpgOrgUrl || item.jpgPreviewUrl || item.jpgUrl);
  if (!url) {
    const msg = fmt === 'raw' ? '没有 RAW 地址' : '没有 JPG 地址';
    updateDownloadEntry(id, { status: 'error', error: msg, endedAt: Date.now() });
    return { ok: false, error: msg };
  }
  const fileName = sanitizeFileName(`${item.stem}.${fmt === 'raw' ? 'ARW' : 'JPG'}`);
  updateDownloadEntry(id, { status: 'downloading', fileName, got: 0, total: 0, error: '', savedPath: '' });
  logInfo('dlna', 'download.start', `${fileName} ${url.slice(0, 150)}`);
  const headers = { 'User-Agent': UA };
  let res = await downloadUrl({
    url,
    fileName,
    headers,
    onProgress: (got, total) => {
      entry.got = got;
      entry.total = total;
      updateDownloadEntry(id, { got, total });
    },
  });
  // JPG 的 ORG 地址失败时退回预览资源地址再试一次
  if (!res.ok && fmt === 'jpg' && item.jpgOrgUrl && item.jpgPreviewUrl && item.jpgOrgUrl !== item.jpgPreviewUrl) {
    logWarn('dlna', 'download.jpg_fallback', `${fileName} ORG 失败，回退预览资源：${res.error || ''}`);
    res = await downloadUrl({
      url: item.jpgPreviewUrl,
      fileName,
      headers,
      onProgress: (got, total) => updateDownloadEntry(id, { got, total }),
    });
  }
  const endedAt = Date.now();
  if (res.ok) {
    updateDownloadEntry(id, {
      status: 'done',
      got: res.bytes || entry.got,
      total: res.bytes || entry.total,
      savedPath: res.path || '',
      endedAt,
    });
    const rec = {
      fileName,
      fmt,
      bytes: res.bytes || 0,
      path: res.path || '',
      time: endedAt,
      stem: item.stem,
    };
    pushDownloadRecord(rec);
    logInfo('dlna', 'download.ok', `${fileName} ${res.bytes || 0}B → ${res.path || '(浏览器下载)'}`);
    return { ok: true, path: res.path, bytes: res.bytes, fileName };
  }
  let err = res.error || '下载失败';
  if (fmt === 'raw' && /HTTP\s*(404|500|403)/i.test(err)) {
    err = `${err}（相机没有这张照片的 RAW，可能拍摄/传输设置为 JPG，或未开启 RAW 传输）`;
  }
  updateDownloadEntry(id, { status: 'error', error: err, endedAt });
  if (fmt === 'raw' && /HTTP\s*\d+/i.test(err)) logWarn('dlna', 'download.fail', `${fileName} ${err}`);
  else logError('dlna', 'download.fail', `${fileName} ${err}`);
  return { ok: false, error: err, fileName };
}

export function isDownloading() {
  return transferState.downloadActive || transferState.downloads.some((d) => d.status === 'pending' || d.status === 'downloading');
}

export async function downloadSelected() {
  if (transferState.downloadActive) return { ok: false, error: '当前有下载任务进行中' };
  const mode = transferState.view.format || 'raw';
  const list = filteredTransferItems().list.filter((it) => transferState.selected.has(it.id));
  if (!list.length) return { ok: false, error: '请先选择照片' };
  transferState.downloadActive = true;
  // 清掉上一轮已完成的同批次记录，保留正在跑的任务（这里没有并发，安全清空旧列表）
  transferState.downloads = [];
  emitTransfer('batch-start');
  const tasks = [];
  for (const it of list) {
    if (mode === 'jpg' || mode === 'both') tasks.push({ item: it, fmt: 'jpg' });
    if (mode === 'raw' || mode === 'both') tasks.push({ item: it, fmt: 'raw' });
  }
  logInfo('dlna', 'batch.start', `photos=${list.length} mode=${mode} tasks=${tasks.length}`);
  let okCount = 0;
  let failCount = 0;
  let skipped = 0;
  const usedNames = new Set();
  for (const t of tasks) {
    if ((t.fmt === 'raw' && !t.item.hasRaw) || (t.fmt === 'jpg' && !t.item.hasJpg)) {
      skipped += 1;
      continue;
    }
    // 同名冲突（例如同时下载 JPG+RAW 不冲突；仅防重复条目）
    const baseName = `${t.item.stem}.${t.fmt === 'raw' ? 'ARW' : 'JPG'}`;
    if (usedNames.has(baseName.toLowerCase())) continue;
    usedNames.add(baseName.toLowerCase());
    // 若目标位置已有同名，原生 MediaStore 会自动加 (2)；不需要 JS 改名
    const r = await downloadItem(t.item, t.fmt, { dlId: `batch_${t.item.id}_${t.fmt}`, silent: true });
    if (r.ok) okCount += 1; else failCount += 1;
    emitTransfer('batch-progress');
  }
  transferState.downloadActive = false;
  emitTransfer('batch-done');
  logInfo('dlna', 'batch.done', `ok=${okCount} fail=${failCount} skipped=${skipped}`);
  return { ok: failCount === 0, okCount, failCount, skipped, total: tasks.length };
}

export function getTransferState() {
  return transferState;
}

export async function testTransferConnection() {
  const c = readTransferConfig();
  const base = `http://${c.ip}:${c.port}`;
  const r = await getText(`${base}/DmsDescPush.xml`);
  if (r.ok) {
    logInfo('dlna', 'test.ok', `${base}/DmsDescPush.xml`);
    return { ok: true, message: `相机 DLNA 服务可连接（${c.ip}:${c.port}）` };
  }
  const r2 = await getText(`${base}/dd.xml`);
  if (r2.ok) {
    logInfo('dlna', 'test.ok', `${base}/dd.xml`);
    return { ok: true, message: `相机 DLNA 服务可连接（${c.ip}:${c.port}）` };
  }
  const msg = r.error || r2.error || '无响应';
  logWarn('dlna', 'test.fail', `${base} ${msg}`);
  return { ok: false, message: `连接失败：${msg}` };
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => emitTransfer('online'));
  window.addEventListener('offline', () => emitTransfer('offline'));
}

// 方便 Node/测试检查
export const __test__ = { normalizeItems, parseDidl, parseSoapEnvelope, makeOrgUrl, encodeDlnaProto, fileStem, classifyRes, isDateContainer };