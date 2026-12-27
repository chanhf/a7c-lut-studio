// DLNA 传图客户端（按机身原厂协议：DmsDescPush.xml -> XPushList X_TransferStart / X_GetPushRoot
// -> ContentDirectory Browse；A7C 2.03 的 XPlsDesc 只有 X_GetPushRoot，没有 X_GetContentList）
// RAW 走 /ORG_<stem>.ARW?!<oid>!... 规则；缩略图小请求经原生桥取回转 dataURL，原图/RAW 走 bridge.downloadUrl。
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
    pageCount: Number(t.browsePageCount || 200),
    browseSort: t.browseSort !== undefined ? String(t.browseSort).trim() : '',
    browseConcurrency: Number(t.browseConcurrency || 3),
    maxItems: Number(t.maxItems || 1200),
    thumbConcurrency: Number(t.thumbConcurrency || 8),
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
let connectRunSeq = 0;
let activeDateReader = null;
export const transferState = {
  connected: false,
  connecting: false,
  busyText: '',
  items: [],
  knownDates: [],
  dateCounts: {},
  doneDates: [],
  readingTarget: '',
  selected: new Set(),
  thumbCache: new Map(),
  thumbQueue: [],
  thumbActive: 0,
  view: { date: 'all', query: '', kind: 'all', format: 'raw', sort: 'desc', limit: 120 },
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
  connectRunSeq += 1;
  if (activeDateReader) { activeDateReader.dispose(); activeDateReader = null; }
  transferState.connected = false;
  transferState.connecting = false;
  transferState.busyText = '';
  transferState.items = [];
  transferState.knownDates = [];
  transferState.dateCounts = {};
  transferState.doneDates = [];
  transferState.readingTarget = '';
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

// 原厂 XPushList：X_GetPushRoot 返回当前传输会话的根 ObjectID（A7C 2.03 固件 XPlsDesc 定义）
async function xGetPushRoot(base) {
  try {
    const r = await postSoap(
      `${base}/upnp/control/XPushList`,
      'urn:schemas-sony-com:service:XPushList:1#X_GetPushRoot',
      soapEnvelope('XPushList', 'X_GetPushRoot', ''),
    );
    if (!r.ok) throw new Error(`HTTP ${r.status || 0} ${r.error || ''}`.trim());
    const doc = parseXml(r.text);
    const el = firstByLocal(doc, 'ObjectID');
    const id = el ? String(el.textContent || '').trim() : '';
    if (!id) throw new Error('响应里没有 ObjectID');
    logInfo('dlna', 'X_GetPushRoot', id);
    return id;
  } catch (e) {
    logWarn('dlna', 'X_GetPushRoot', e.message || String(e));
    return '';
  }
}

async function contentDirectoryBrowse(base, controlPath, containerId, startIndex = 0, requestCount = 100, sortCriteria = '') {
  // 注意：A7C FW2.03 真机上 Browse 传非空 SortCriteria 会导致读取失败；默认必须保持空字符串。
  // 最新在前改由 browseViaContentDirectory 的「编号趋势检测 + 尾部倒读」保证。
  const sort = String(sortCriteria || '').trim();
  const inner = `<ObjectID>${escapeXml(containerId)}</ObjectID><BrowseFlag>BrowseDirectChildren</BrowseFlag>` +
    `<Filter>*</Filter><StartingIndex>${startIndex}</StartingIndex><RequestedCount>${requestCount}</RequestedCount><SortCriteria>${escapeXml(sort)}</SortCriteria>`;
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

function normalizeDateTitle(title) {
  return String(title || '').trim().replace(/_/g, '-').replace(/\//g, '-');
}

function rawTitleNumber(title) {
  const nums = String(fileStem(title) || '').match(/\d+/g);
  if (!nums || !nums.length) return null;
  return Number(nums[nums.length - 1]);
}

// 固件忽略 SortCriteria 时会按升序返回（旧照片/小号在前）。用首页编号趋势判断，
// 若是升序就改为从 TotalMatches 末尾倒着分页，保证最前面的就是最新照片。
function rawItemsLookAscending(items) {
  if (!items || items.length < 2) return false;
  const nums = items.map((it) => rawTitleNumber(it.title)).filter((n) => Number.isFinite(n));
  if (nums.length < 2) return false;
  let up = 0;
  let down = 0;
  for (let i = 1; i < nums.length; i += 1) {
    if (nums[i] > nums[i - 1]) up += 1;
    else if (nums[i] < nums[i - 1]) down += 1;
  }
  return up > down;
}

// 原厂协议：入口 ObjectID 来自 X_GetPushRoot；用机身 ContentDirectory Browse 读取。
// 根/结构容器先遍历出日期目录并立即发布；日期目录按所选日期按需读取：
// 选“全部”时按新到旧并发读取，选定某个日期后停止其它日期，只读该日期（未读日期点选再读）。
async function browseViaContentDirectory(base, controlPath, rootId, onProgress, onItems, onDates) {
  const page = cfg().pageCount;
  const max = cfg().maxItems;
  const concurrency = Math.max(1, Math.min(4, cfg().browseConcurrency || 3));
  const rawItems = [];
  const rawSeen = new Set();
  const structureVisited = new Set();
  const dateNodes = new Map();   // 日期 -> { id, ctx }
  const dateCounts = {};         // 日期 -> 根容器 childCount，日期一出现就用于显示张数
  const tasks = new Map();       // 日期 -> 读取任务
  const doneDates = new Set();
  const errorDates = new Set();
  let calls = 0;
  let lastProgressAt = 0;
  let activeSort = cfg().browseSort || '';
  let alive = true;
  let workerRunning = false;
  let wakeResolvers = [];

  const noteDate = (d, nodeId, childCount) => {
    if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    let changed = false;
    if (!dateNodes.has(d)) {
      dateNodes.set(d, { id: nodeId || d, ctx: d });
      changed = true;
    }
    const cnt = Number(childCount || 0) || 0;
    if (cnt > 0 && dateCounts[d] !== cnt) {
      dateCounts[d] = cnt;
      changed = true;
    }
    if (changed && onDates) {
      try { onDates(Array.from(dateNodes.keys()).sort((a, b) => b.localeCompare(a)), { ...dateCounts }); } catch (_) {}
    }
  };
  // 若用户手动配置了非空 SortCriteria 且机身拒绝，自动退回已知可用的空 SortCriteria
  const fetchPage = async (cid, startIndex) => {
    try {
      return await contentDirectoryBrowse(base, controlPath, cid, startIndex, page, activeSort);
    } catch (e) {
      if (activeSort) {
        logWarn('dlna', 'browse.sort.fallback', `sort=${activeSort} 失败：${e.message || e} → 改用空 SortCriteria`);
        activeSort = '';
        return contentDirectoryBrowse(base, controlPath, cid, startIndex, page, '');
      }
      throw e;
    }
  };
  const selectedTarget = () => {
    const d = transferState.view && transferState.view.date;
    return (d && d !== 'all' && /^\d{4}-\d{2}-\d{2}$/.test(d)) ? d : 'all';
  };
  const isAllowed = (date) => {
    if (!date) return true;
    const t = selectedTarget();
    return t === 'all' || t === date;
  };
  const pushRaw = (it, dateCtx) => {
    if (rawItems.length >= max) return false;
    const key = `${it.id || ''}|${it.title || ''}`;
    if (rawSeen.has(key)) return false;
    rawSeen.add(key);
    const dt = (it.date || '').slice(0, 10);
    const dateVal = /^\d{4}-\d{2}-\d{2}$/.test(dt) ? dt : dateCtx;
    rawItems.push({ ...it, dateContext: dateVal });
    return true;
  };
  const pushItems = (items, dateCtx) => {
    let added = 0;
    for (const it of items || []) {
      if (pushRaw(it, dateCtx)) added += 1;
      if (rawItems.length >= max) break;
    }
    return added;
  };
  const progress = (text) => {
    if (!onProgress) return;
    const now = Date.now();
    if (now - lastProgressAt < 180) return;
    lastProgressAt = now;
    onProgress(text);
  };
  const wake = () => {
    if (!wakeResolvers.length) return;
    const list = wakeResolvers;
    wakeResolvers = [];
    for (const fn of list) { try { fn(); } catch (_) {} }
  };
  const waitWake = () => new Promise((resolve) => { wakeResolvers.push(resolve); });

  // 结构容器（根/PushRoot/PhotoRoot/DateView）：只遍历出日期目录，不进入日期目录取照片
  const walkStructure = async (containerId, depth) => {
    if (!alive || !containerId || structureVisited.has(containerId) || calls >= 80 || rawItems.length >= max || depth > 6) return;
    structureVisited.add(containerId);
    let start = 0;
    const children = [];
    for (let g = 0; g < 60 && rawItems.length < max && calls < 80; g += 1) {
      if (!alive) return;
      calls += 1;
      const resp = await fetchPage(containerId, start);
      if (!alive) return;
      const parsed = parseDidl(resp.resultXml || '');
      const got = parsed.containers.length + parsed.items.length;
      const total = Number(resp.totalMatches || 0) || got;
      const actual = Number(resp.numberReturned || 0) || got;

      // 非日期容器里若直接挂着大量照片且机身忽略排序，同样用尾部倒读保证最新在前
      if (g === 0 && parsed.containers.length === 0 && parsed.items.length >= 2
        && total > parsed.items.length && rawItemsLookAscending(parsed.items)) {
        logInfo('dlna', 'browse.order', `container=${containerId} detected=asc total=${total} got=${parsed.items.length} mode=tail-first`);
        const deferred = parsed.items.slice();
        let tailStart = Math.max(0, total - actual);
        while (tailStart > 0 && rawItems.length < max && calls < 80) {
          if (!alive) return;
          calls += 1;
          try {
            const r2 = await fetchPage(containerId, tailStart);
            if (!alive) return;
            const p2 = parseDidl(r2.resultXml || '');
            const added2 = pushItems(p2.items, '');
            if (added2 && onItems) onItems(rawItems.slice());
            if (added2) progress(`已读取 ${rawItems.length} 张…`);
            const step = Number(r2.numberReturned || 0) || (p2.containers.length + p2.items.length);
            if (!step) break;
            tailStart = Math.max(0, tailStart - step);
          } catch (e) {
            logWarn('dlna', 'browse.tail.fail', `container=${containerId} start=${tailStart} ${e.message || e}`);
            break;
          }
        }
        if (!alive) return;
        const addedOld = pushItems(deferred, '');
        if (addedOld && onItems) onItems(rawItems.slice());
        if (addedOld) progress(`已读取 ${rawItems.length} 张…`);
        break;
      }

      const added = pushItems(parsed.items, '');
      if (added && onItems) onItems(rawItems.slice());
      for (const c of parsed.containers) {
        if (rawItems.length >= max) break;
        const title = String(c.title || '').trim();
        if (isDateContainer(title)) {
          noteDate(normalizeDateTitle(title), c.id, c.childCount);
        } else {
          children.push({ id: c.id, title, order: children.length });
        }
      }
      if (added && rawItems.length) progress(`已读取 ${rawItems.length} 张…`);
      if (resp.numberReturned > 0) {
        if (resp.totalMatches > 0 && start + resp.numberReturned >= resp.totalMatches) break;
        start += resp.numberReturned;
      } else if (got < page || got === 0) {
        break;
      } else {
        start += got;
      }
    }
    if (!children.length || rawItems.length >= max || !alive) return;
    let idx = 0;
    const n = Math.max(1, Math.min(concurrency, children.length));
    const run = async () => {
      while (idx < children.length && alive && rawItems.length < max) {
        const node = children[idx];
        idx += 1;
        await walkStructure(node.id, depth + 1);
      }
    };
    await Promise.all(Array.from({ length: n }, () => run()));
  };

  // 读取某个日期目录；每次请求前后都检查当前所选日期，选日期后立即丢弃其它日期的返回并不再翻页
  const walkDate = async (containerId, date, depth, task) => {
    const releaseFirst = () => { try { task.releaseFirst(); } catch (_) {} };
    if (!alive || !isAllowed(date)) { task.aborted = true; releaseFirst(); return; }
    if (!containerId || task.visited.has(containerId) || calls >= 80 || rawItems.length >= max || depth > 6) {
      releaseFirst();
      return;
    }
    task.visited.add(containerId);
    let start = 0;
    const subChildren = [];
    for (let g = 0; g < 60 && rawItems.length < max && calls < 80; g += 1) {
      if (!alive || !isAllowed(date)) { task.aborted = true; break; }
      calls += 1;
      let resp;
      try {
        resp = await fetchPage(containerId, start);
      } catch (e) {
        releaseFirst();
        throw e;
      }
      if (!alive || !isAllowed(date)) { task.aborted = true; break; }
      const parsed = parseDidl(resp.resultXml || '');
      const got = parsed.containers.length + parsed.items.length;
      const total = Number(resp.totalMatches || 0) || got;
      const actual = Number(resp.numberReturned || 0) || got;

      if (g === 0 && parsed.containers.length === 0 && parsed.items.length >= 2
        && total > parsed.items.length && rawItemsLookAscending(parsed.items)) {
        logInfo('dlna', 'browse.order', `container=${containerId} detected=asc total=${total} got=${parsed.items.length} mode=tail-first`);
        const deferred = parsed.items.slice();
        let tailStart = Math.max(0, total - actual);
        while (tailStart > 0 && rawItems.length < max && calls < 80) {
          if (!alive || !isAllowed(date)) { task.aborted = true; break; }
          calls += 1;
          try {
            const r2 = await fetchPage(containerId, tailStart);
            if (!alive || !isAllowed(date)) { task.aborted = true; break; }
            const p2 = parseDidl(r2.resultXml || '');
            const added2 = pushItems(p2.items, date);
            if (added2 && alive && isAllowed(date) && onItems) onItems(rawItems.slice());
            if (added2) progress(`已读取 ${rawItems.length} 张…`);
            const step = Number(r2.numberReturned || 0) || (p2.containers.length + p2.items.length);
            if (!step) break;
            tailStart = Math.max(0, tailStart - step);
          } catch (e) {
            logWarn('dlna', 'browse.tail.fail', `container=${containerId} start=${tailStart} ${e.message || e}`);
            break;
          }
        }
        if (task.aborted || !alive || !isAllowed(date)) { releaseFirst(); return; }
        const addedOld = pushItems(deferred, date);
        if (addedOld && onItems) onItems(rawItems.slice());
        if (addedOld) progress(`已读取 ${rawItems.length} 张…`);
        releaseFirst();
        break;
      }

      const added = pushItems(parsed.items, date);
      if (added && onItems) onItems(rawItems.slice());
      for (const c of parsed.containers) {
        if (rawItems.length >= max) break;
        subChildren.push({ id: c.id, order: subChildren.length });
      }
      if (added && rawItems.length) progress(`已读取 ${rawItems.length} 张…`);
      if (g === 0) releaseFirst();
      if (resp.numberReturned > 0) {
        if (resp.totalMatches > 0 && start + resp.numberReturned >= resp.totalMatches) break;
        start += resp.numberReturned;
      } else if (got < page || got === 0) {
        break;
      } else {
        start += got;
      }
    }
    releaseFirst();
    if (task.aborted || !alive || rawItems.length >= max) return;
    for (const c of subChildren) {
      if (!alive || !isAllowed(date)) { task.aborted = true; break; }
      await walkDate(c.id, date, depth + 1, task);
      if (task.aborted) break;
    }
  };

  const makeTask = (date) => {
    const node = dateNodes.get(date);
    if (!node) return null;
    const cur = tasks.get(date);
    if (cur && (cur.status === 'running' || cur.status === 'done' || cur.status === 'error')) return cur;
    const task = { date, status: 'running', aborted: false, visited: new Set(), firstResolved: false };
    task.firstPage = new Promise((resolve) => {
      task.releaseFirst = () => {
        if (task.firstResolved) return;
        task.firstResolved = true;
        resolve();
      };
    });
    tasks.set(date, task);
    logInfo('dlna', 'date.start', `date=${date} target=${selectedTarget()}`);
    task.promise = (async () => {
      try {
        await walkDate(node.id, date, 1, task);
        if (!alive) return task;
        if (task.aborted) {
          task.status = 'idle';
          logInfo('dlna', 'date.abort', `date=${date} target=${selectedTarget()}`);
        } else {
          task.status = 'done';
          doneDates.add(date);
          transferState.doneDates = Array.from(doneDates);
          const cnt = rawItems.filter((x) => x.dateContext === date || String(x.date || '').slice(0, 10) === date).length;
          logInfo('dlna', 'date.done', `date=${date} items=${cnt}`);
          emitTransfer('dates');
        }
      } catch (e) {
        task.status = 'error';
        errorDates.add(date);
        logWarn('dlna', 'date.fail', `date=${date} ${e.message || e}`);
      } finally {
        task.releaseFirst();
        if (tasks.get(date) === task && task.status === 'idle') tasks.delete(date);
      }
      return task;
    })();
    return task;
  };

  const runDatePool = async (list) => {
    let idx = 0;
    const n = Math.max(1, Math.min(concurrency, list.length));
    const run = async () => {
      while (idx < list.length && alive && rawItems.length < max && selectedTarget() === 'all') {
        const date = list[idx];
        idx += 1;
        if (doneDates.has(date) || errorDates.has(date)) continue;
        const t = makeTask(date);
        if (!t) continue;
        await t.promise;
      }
    };
    await Promise.all(Array.from({ length: n }, () => run()));
  };

  const sortedDates = () => Array.from(dateNodes.keys()).sort((a, b) => b.localeCompare(a));
  const runUntilSatisfied = async () => {
    while (alive) {
      const target = selectedTarget();
      if (target !== 'all') {
        if (doneDates.has(target) || errorDates.has(target) || !dateNodes.has(target)) break;
        const t = makeTask(target);
        if (!t || t.status === 'done' || t.status === 'error' || t.status === 'idle') break;
        await Promise.race([t.promise, waitWake()]);
        continue;
      }
      const pending = sortedDates().filter((d) => !doneDates.has(d) && !errorDates.has(d));
      if (!pending.length) break;
      const tFirst = makeTask(pending[0]);
      if (!tFirst) break;
      // 全部模式：先等最新日期返回第一页并在界面显示，再并发读取其余日期
      await Promise.race([tFirst.firstPage, tFirst.promise, waitWake()]);
      if (!alive) break;
      if (selectedTarget() !== 'all') continue;
      const rest = pending.slice(1);
      const waits = [tFirst.promise];
      if (rest.length) waits.push(runDatePool(rest));
      await Promise.race([Promise.all(waits), waitWake()]);
    }
  };

  const needsRead = () => {
    if (!alive) return false;
    const target = selectedTarget();
    if (target !== 'all') {
      return dateNodes.has(target) && !doneDates.has(target) && !errorDates.has(target);
    }
    return sortedDates().some((d) => !doneDates.has(d) && !errorDates.has(d));
  };

  const reader = {
    // 相册里切换日期时调用：立即唤醒读取调度，停止其它日期，只读目标日期（已读完则不发请求）
    onDateChange() {
      if (!alive) return;
      const target = selectedTarget();
      transferState.readingTarget = target;
      wake();
      if (workerRunning) {
        emitTransfer('dates');
        emitTransfer('progress');
        return;
      }
      if (!needsRead()) {
        emitTransfer('dates');
        return;
      }
      workerRunning = true;
      transferState.readingTarget = target;
      if (typeof reader.onReadStart === 'function') {
        try { reader.onReadStart(target); } catch (_) {}
      }
      Promise.resolve().then(async () => {
        try {
          await runUntilSatisfied();
        } catch (e) {
          logWarn('dlna', 'date.worker.fail', e.message || e);
        } finally {
          workerRunning = false;
          if (alive && typeof reader.onReadEnd === 'function') {
            try { reader.onReadEnd(target); } catch (_) {}
          }
        }
      });
    },
    dispose() {
      if (!alive) return;
      alive = false;
      wake();
    },
    async startInitial() {
      transferState.readingTarget = selectedTarget();
      workerRunning = true;
      try { await runUntilSatisfied(); }
      finally { workerRunning = false; }
    },
    info() {
      return { dates: Array.from(dateNodes.keys()), done: Array.from(doneDates), errors: Array.from(errorDates) };
    },
  };

  if (activeDateReader && activeDateReader !== reader) {
    try { activeDateReader.dispose(); } catch (_) {}
  }
  activeDateReader = reader;

  await walkStructure(rootId, 0);
  if (dateNodes.size && alive) await reader.startInitial();
  if (alive) {
    if (onProgress) onProgress(`已读取 ${rawItems.length} 张…`);
    const info = reader.info();
    logInfo('dlna', 'browse.cd', `root=${rootId} items=${rawItems.length} containers=${structureVisited.size} calls=${calls} datesDone=${info.done.length}/${info.dates.length} sort=${activeSort || '(empty)'}`);
  }
  return rawItems;
}

async function browseOriginal(base, controlPath, roots, onProgress, onItems, onDates) {
  let lastErr = '';
  for (const root of roots) {
    try {
      const items = await browseViaContentDirectory(base, controlPath, root, onProgress, onItems, onDates);
      if (items.length) return { items, root };
      logInfo('dlna', 'browse.empty', `root=${root}`);
    } catch (e) {
      lastErr = e.message || String(e);
      logWarn('dlna', 'browse.fail', `root=${root} ${lastErr}`);
      // 已经读到并显示了一部分时不再重试其它根，避免列表跳变/重复请求
      if (transferState.items.length) return { items: null, root, partial: true };
    }
  }
  const err = new Error(`原厂 DLNA 读取失败：${lastErr || '没有返回照片'}`);
  err.code = 'original_empty';
  throw err;
}

// 相册排序：desc=最新日期在前、同日期文件名大的在前；asc 反之；未知日期始终排最后
function compareItems(a, b, sort = 'desc') {
  const asc = sort === 'asc';
  const da = a.date === '未知日期' ? '' : (a.date || '');
  const db = b.date === '未知日期' ? '' : (b.date || '');
  if (da !== db) {
    if (!da) return 1;
    if (!db) return -1;
    return asc ? da.localeCompare(db) : db.localeCompare(da);
  }
  const cmp = String(a.stem || '').localeCompare(String(b.stem || ''), 'en', { numeric: true });
  return asc ? cmp : -cmp;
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
    let hasRawEntry = false;
    let hasJpgEntry = false;
    let rawUrl = '';
    let jpgOrgUrl = '';
    let jpgPreviewUrl = '';
    let thumbUrl = '';
    let thumbSize = Infinity;
    let previewUrl = '';
    let previewScore = 0;
    let jpgSizeHint = 0;
    let rawSizeHint = 0;
    const sizes = [];
    for (const e of g.entries) {
      const isRawEntry = e.ext === 'ARW';
      if (isRawEntry) hasRawEntry = true;
      else hasJpgEntry = true;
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
          hasRawEntry = true;
        }
      }
      const previewRes = clsMap.sm || clsMap.lrg || clsMap.tn || clsMap.other || (resList.find((r) => classifyRes(r.url, r.protocolInfo, r.resolution) !== 'video'));
      const previewCand = clsMap.lrg || clsMap.sm || clsMap.tn || clsMap.other;
      if (previewCand && previewCand.url) {
        const score = clsMap.lrg ? 3 : clsMap.sm ? 2 : clsMap.tn ? 1 : 0;
        if (score > previewScore) {
          previewScore = score;
          previewUrl = previewCand.url;
        }
      }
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
    const rawEntry = g.entries.find((e) => e.ext === 'ARW');
    const name = jpgEntry ? jpgEntry.title : (g.titles[0] || `${g.stem}.ARW`);
    const rawName = rawEntry ? rawEntry.title : `${g.stem}.ARW`;
    const item = {
      id: g.key,
      key: g.key,
      stem: g.stem,
      name,
      rawName,
      date: g.date || '未知日期',
      hasRaw: !!hasRaw && !!rawUrl,
      hasJpg: !!jpgPreviewUrl || !!jpgOrgUrl,
      hasRawEntry,
      hasJpgEntry,
      rawUrl,
      jpgUrl: jpgOrgUrl || jpgPreviewUrl,
      jpgPreviewUrl: jpgPreviewUrl || jpgOrgUrl,
      jpgOrgUrl,
      thumbUrl,
      previewUrl: previewUrl || thumbUrl || jpgPreviewUrl || rawUrl || '',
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
  result.sort((a, b) => compareItems(a, b, 'desc'));
  return result;
}

export function getDates(items = transferState.items, sort = transferState.view.sort, extraDates = transferState.knownDates) {
  const set = new Set();
  for (const it of items || []) if (it.date && it.date !== '未知日期') set.add(it.date);
  for (const d of extraDates || []) if (/^\d{4}-\d{2}-\d{2}$/.test(d)) set.add(d);
  const dir = sort === 'asc' ? 1 : -1;
  return Array.from(set).sort((a, b) => a.localeCompare(b) * dir);
}

function matchesKind(it, kind) {
  if (kind === 'raw') {
    // RAW 筛选只认机身明确列出的 ARW 条目/资源；从预览资源猜出来的 ORG RAW 不能算真实 RAW，
    // 否则只读某个日期时（该日期没有 ARW 条目）会把纯 JPG 照片也筛进 RAW。
    return typeof it.hasRawEntry === 'boolean' ? it.hasRawEntry : false;
  }
  if (kind === 'jpg') return typeof it.hasJpgEntry === 'boolean' ? it.hasJpgEntry : !!it.hasJpg;
  return true;
}

export function filteredTransferItems() {
  const { date, query, kind, limit, sort } = transferState.view;
  const k = kind === 'jpg' || kind === 'raw' ? kind : 'all';
  const q = String(query || '').trim().toLowerCase();
  const out = transferState.items.filter((it) => {
    if (date && date !== 'all' && it.date !== date) return false;
    if (!matchesKind(it, k)) return false;
    if (q) {
      const hay = `${it.stem} ${it.name} ${it.titles.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  // items 默认已按倒序归并；正序时再按同一规则翻转，保证日期与文件名都一致
  if (sort === 'asc') out.sort((a, b) => compareItems(a, b, 'asc'));
  return { list: out.slice(0, limit), total: out.length, limited: out.length > limit };
}

export async function connectCamera() {
  if (transferState.connecting) return false;
  connectRunSeq += 1;
  const runId = connectRunSeq;
  if (activeDateReader) { try { activeDateReader.dispose(); } catch (_) {} activeDateReader = null; }
  transferState.connecting = true;
  transferState.lastError = '';
  transferState.busyText = '正在连接相机…';
  transferState.items = [];
  transferState.knownDates = [];
  transferState.dateCounts = {};
  transferState.doneDates = [];
  transferState.readingTarget = '';
  transferState.connected = false;
  transferState.loadedAt = 0;
  transferState.selected.clear();
  transferState.thumbCache.clear();
  transferState.thumbQueue = [];
  transferState.thumbActive = 0;
  transferState.view.date = 'all';
  transferState.view.query = '';
  transferState.view.kind = 'all';
  transferState.view.limit = cfg().pageSize;
  emitTransfer('connecting');
  const c = readTransferConfig();
  logInfo('dlna', 'connect.start', `http://${c.ip}:${c.port} sort=${cfg().browseSort || '(empty)'}`);
  let lastPublishAt = 0;
  let lastPublishedSig = '';
  let publishTimer = null;
  let pendingRaw = null;
  // 边读边显示：每读到一批照片就归并并通知相册；并发读取时限制整理频率，并保证节流后的最后一批也会刷新
  const publish = (raw, force = false) => {
    if (runId !== connectRunSeq) return;
    const now = Date.now();
    if (!force && lastPublishAt && now - lastPublishAt < 120) {
      pendingRaw = raw;
      if (transferState.items.length) transferState.busyText = `正在读取相册… 已显示 ${transferState.items.length} 张`;
      if (!publishTimer) {
        publishTimer = setTimeout(() => {
          publishTimer = null;
          if (runId !== connectRunSeq || !transferState.connecting) return;
          const latest = pendingRaw;
          pendingRaw = null;
          if (latest) publish(latest, true);
        }, Math.max(10, 130 - (now - lastPublishAt)));
      }
      return;
    }
    lastPublishAt = now;
    pendingRaw = null;
    const items = normalizeItems(raw);
    logInfo('dlna', 'normalize.raw', `photos=${items.length} rawEntry=${items.filter((x) => x.hasRawEntry).length} raw=${items.filter((x) => x.hasRaw).length} rawDerived=${items.filter((x) => x.rawDerived).length} jpg=${items.filter((x) => x.hasJpg).length}`);
    if (!items.length) return;
    const sig = `${items.length}|${raw.length}|${items[0].id}|${items[items.length - 1].id}`;
    if (!force && sig === lastPublishedSig) return;
    lastPublishedSig = sig;
    transferState.items = items;
    if (!transferState.connected) {
      transferState.connected = true;
      transferState.loadedAt = Date.now();
    }
    emitTransfer('items');
  };
  const onDates = (dates, counts) => {
    if (runId !== connectRunSeq) return;
    transferState.knownDates = dates.slice();
    if (counts) transferState.dateCounts = { ...counts };
    const countPart = counts ? ` counts=${dates.map((d) => `${d}:${counts[d] || 0}`).join(',')}` : '';
    logInfo('dlna', 'dates.known', `count=${dates.length} ${dates.join(',')}${countPart}`);
    emitTransfer('dates');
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
  const flushPublish = () => {
    if (runId !== connectRunSeq) return;
    if (publishTimer) { clearTimeout(publishTimer); publishTimer = null; }
    if (pendingRaw) {
      const tail = pendingRaw;
      pendingRaw = null;
      publish(tail, true);
    }
  };
  const bindReader = () => {
    const reader = activeDateReader;
    if (!reader) return;
    // 初次连接完成后，相册切换日期时按需只读目标日期；这里同步 reading/connected 状态
    reader.onReadStart = (target) => {
      if (runId !== connectRunSeq) return;
      transferState.readingTarget = target;
      transferState.connecting = true;
      transferState.busyText = target === 'all' ? '正在读取相册…' : `正在读取 ${target}…`;
      logInfo('dlna', 'date.read.start', `target=${target}`);
      emitTransfer('dates');
      emitTransfer('progress');
    };
    reader.onReadEnd = () => {
      if (runId !== connectRunSeq) return;
      flushPublish();
      transferState.readingTarget = '';
      transferState.connecting = false;
      transferState.busyText = '';
      transferState.connected = transferState.connected || transferState.items.length > 0;
      transferState.loadedAt = Date.now();
      logInfo('dlna', 'date.read.end', `items=${transferState.items.length} dates=${getDates(transferState.items).length} done=${transferState.doneDates.length}/${transferState.knownDates.length}`);
      emitTransfer('connected');
    };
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
    // 原厂流程：X_GetPushRoot 拿本次传输根 ObjectID，再用 ContentDirectory Browse 读取
    const roots = [];
    if (disc.pushMode) {
      onProgress('正在获取原厂相册根目录…');
      const pushRoot = await xGetPushRoot(disc.base);
      if (pushRoot) roots.push(pushRoot);
    }
    for (const r of ['PushRoot', 'PhotoRoot', '0']) {
      if (!roots.includes(r)) roots.push(r);
    }
    onProgress('正在按原厂协议读取相机相册…');
    const res = await browseOriginal(disc.base, transferState.controlUrl, roots, onProgress, onItems, onDates);
    bindReader();
    flushPublish();
    const rawItems = res.items || [];
    if (!rawItems.length && !transferState.items.length) {
      throw new Error('相机没有返回照片（请确认相机停在「发送到智能手机 → 在智能手机上选择」）');
    }
    onProgress('正在整理缩略图列表…');
    const items = rawItems.length ? normalizeItems(rawItems) : transferState.items;
    if (!items.length) throw new Error('没有可显示的 JPG/RAW 照片条目');
    transferState.items = items;
    transferState.connected = true;
    transferState.loadedAt = Date.now();
    transferState.busyText = '';
    transferState.connecting = false;
    transferState.readingTarget = '';
    if (publishTimer) { clearTimeout(publishTimer); publishTimer = null; }
    const rinfo = activeDateReader && activeDateReader.info ? activeDateReader.info() : { done: [], dates: [] };
    logInfo('dlna', 'connect.ok', `raw=${rawItems.length} photos=${items.length} dates=${getDates(items).length} knownDates=${transferState.knownDates.length} datesDone=${rinfo.done.length}/${Math.max(rinfo.dates.length, transferState.knownDates.length)} protocol=original root=${res.root} pushMode=${disc.pushMode} sort=${transferState.view.sort || 'desc'}`);
    emitTransfer('connected');
    return true;
  } catch (e) {
    if (publishTimer) { clearTimeout(publishTimer); publishTimer = null; }
    transferState.connecting = false;
    transferState.busyText = '';
    transferState.readingTarget = '';
    if (transferState.items.length) {
      // 已经读到一部分照片：保留可浏览内容，只记录告警
      transferState.connected = true;
      transferState.loadedAt = Date.now();
      transferState.lastError = '';
      bindReader();
      logWarn('dlna', 'connect.partial', `${e.message || e} · 已保留 ${transferState.items.length} 张`);
      emitTransfer('connected');
      return true;
    }
    if (activeDateReader) { try { activeDateReader.dispose(); } catch (_) {} activeDateReader = null; }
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

// 相册点击放大预览：优先取机身的大预览资源（LRG → SM → TN），
// 直连失败或桌面浏览器无原生桥时经原生 httpRequest 回退为 dataURL。
export async function fetchPreviewImage(item) {
  if (!item) return '';
  const urls = [];
  const push = (u) => {
    const s = String(u || '');
    if (s && !urls.includes(s)) urls.push(s);
  };
  push(item.previewUrl);
  push(item.thumbUrl);
  if (!urls.length) return '';
  if (!hasNativeBridge()) return urls[0];
  for (const url of urls) {
    try {
      const r = await httpRequest({ method: 'GET', url, headers: { 'User-Agent': UA }, timeoutMs: cfg().timeoutMs });
      if (r.ok && r.bytes && r.bytes.length) return `data:image/jpeg;base64,${bytesToBase64(r.bytes)}`;
    } catch (e) {
      logDebug('dlna', 'preview.http', `${item.name} ${e.message || e}`);
    }
  }
  return '';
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
  const next = { ...patch };
  if (next.kind !== undefined) next.kind = (next.kind === 'jpg' || next.kind === 'raw') ? next.kind : 'all';
  if (next.sort !== undefined) next.sort = next.sort === 'asc' ? 'asc' : 'desc';
  const prevDate = transferState.view.date || 'all';
  Object.assign(transferState.view, next);
  if (next.date !== undefined && (transferState.view.date || 'all') !== prevDate && activeDateReader) {
    try { activeDateReader.onDateChange(); } catch (_) {}
  }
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
export const __test__ = { normalizeItems, parseDidl, parseSoapEnvelope, makeOrgUrl, encodeDlnaProto, fileStem, classifyRes, isDateContainer, matchesKind };