// 相机连接二维码 / NFC 标签内容解析（纯函数，无 DOM 依赖，便于 Node 单测）
// 参考上游 kalicyh/ImagingEdge-Next 的 QRScannerService 解析规则：
//   WIFI:S:<ssid>;P:<pass>;H:true;;
//   W01:S:<id>;P:<pass>;C:<model>;   → SSID = DIRECT-<S>:<C>（Sony 相机 Wi-Fi 二维码）
//   CAMERA:IP:192.168.122.1;PORT:64321;NAME:...
//   http://192.168.122.1:64321 / 192.168.122.1:64321 / key=value 形式

function splitEscapedSegments(payload) {
  const segments = [];
  let buf = '';
  let escaped = false;
  for (const ch of String(payload || '')) {
    if (escaped) { buf += ch; escaped = false; continue; }
    if (ch === '\\') { escaped = true; continue; }
    if (ch === ';') {
      const seg = buf.trim();
      if (seg) segments.push(seg);
      buf = '';
      continue;
    }
    buf += ch;
  }
  const tail = buf.trim();
  if (tail) segments.push(tail);
  if (escaped) buf += '\\';
  return segments;
}

function splitFirstUnescaped(input, sep) {
  let escaped = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (escaped) { escaped = false; continue; }
    if (ch === '\\') { escaped = true; continue; }
    if (ch === sep) {
      const key = input.slice(0, i).trim();
      const value = input.slice(i + 1).trim();
      if (!key) return null;
      return [key, value];
    }
  }
  return null;
}

function parseKeyValues(payload) {
  const params = {};
  for (const seg of splitEscapedSegments(payload)) {
    const kv = splitFirstUnescaped(seg, ':');
    if (!kv) continue;
    params[kv[0]] = kv[1];
  }
  return params;
}

function portOr(value, fallback) {
  const n = parseInt(String(value || ''), 10);
  return Number.isFinite(n) && n > 0 && n < 65536 ? n : fallback;
}

function ipPortFromString(text) {
  const t = String(text || '').trim();
  const m = /^((?:\d{1,3}\.){3}\d{1,3})(?::(\d{1,5}))?$/.exec(t);
  if (!m) return null;
  const parts = m[1].split('.').map((x) => parseInt(x, 10));
  if (parts.some((x) => !(x >= 0 && x <= 255))) return null;
  return { ip: m[1], port: portOr(m[2], 64321) };
}

/**
 * 解析扫码/文本/NFC 里的相机连接信息。
 * @returns {{kind:'wifi',format:string,ssid:string,password:string,hidden:boolean,raw:string}|{kind:'camera',ip:string,port:number,name:string,raw:string}|null}
 */
export function parseCameraPayload(rawData) {
  const raw = String(rawData == null ? '' : rawData).trim();
  if (!raw) return null;

  if (raw.startsWith('WIFI:')) {
    const params = parseKeyValues(raw.slice(5));
    const ssid = params.S;
    if (!ssid) return null;
    const hidden = String(params.H || params.HIDDEN || '').toLowerCase();
    return {
      kind: 'wifi', format: 'WIFI', ssid,
      password: params.P || '',
      hidden: hidden === 'true' || hidden === '1' || hidden === 'yes',
      raw,
    };
  }

  if (raw.startsWith('W01:')) {
    const params = parseKeyValues(raw.slice(4));
    const s = params.S;
    const p = params.P;
    if (!s || p == null) return null;
    const model = params.C;
    const ssid = model ? `DIRECT-${s}:${model}` : s;
    return { kind: 'wifi', format: 'W01', ssid, password: p, hidden: false, raw };
  }

  if (raw.startsWith('CAMERA:')) {
    const params = {};
    for (const part of raw.slice(7).split(';')) {
      const i = part.indexOf(':');
      if (i > 0) params[part.slice(0, i).trim().toUpperCase()] = part.slice(i + 1).trim();
    }
    if (params.IP) {
      return { kind: 'camera', ip: params.IP, port: portOr(params.PORT, 64321), name: params.NAME || params.IP, raw };
    }
  }

  if (raw.startsWith('{')) {
    try {
      const j = JSON.parse(raw);
      const ssid = j.ssid || j.SSID || j.S || j.wifiSsid;
      const password = j.password || j.PASSWORD || j.P || j.pass;
      if (ssid) {
        return { kind: 'wifi', format: 'JSON', ssid: String(ssid), password: String(password || ''), hidden: !!j.hidden, raw };
      }
      const ip = j.ip || j.IP || j.host || j.HOST;
      if (ip) {
        return { kind: 'camera', ip: String(ip), port: portOr(j.port || j.PORT, 64321), name: String(j.name || j.NAME || ip), raw };
      }
    } catch (_) {}
  }

  // URL：http(s)://host[:port][/...]
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      if (u.hostname) {
        const isHttp = /^https?:$/i.test(u.protocol);
        const ip = u.hostname;
        if (isHttp || /^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip) || /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(ip)) {
          return { kind: 'camera', ip, port: portOr(u.port, 64321), name: u.hostname, raw };
        }
      }
    } catch (_) {}
  }

  const ipp = ipPortFromString(raw);
  if (ipp) return { kind: 'camera', ip: ipp.ip, port: ipp.port, name: ipp.ip, raw };

  // 通用 key:value / key=value 含 IP
  const normalized = raw.replace(/=/g, ':').replace(/：/g, ':');
  if (/IP|HOST|ADDRESS/i.test(normalized)) {
    let ip = '';
    let port = 64321;
    let name = '';
    for (const seg of normalized.split(/[;\n\r\s]+/)) {
      const idx = seg.indexOf(':');
      if (idx <= 0) continue;
      const key = seg.slice(0, idx).trim().toUpperCase();
      const val = seg.slice(idx + 1).trim();
      if (key === 'IP' || key === 'HOST' || key === 'ADDRESS') ip = val;
      else if (key === 'PORT' || key === 'P') port = portOr(val, 64321);
      else if (key === 'NAME' || key === 'DEVICE') name = val;
    }
    if (ip) return { kind: 'camera', ip, port, name: name || ip, raw };
  }
  return null;
}

// ---------------------------------------------------------------------------
// NFC：Wi-Fi Simple Configuration（WSC）TLV 与 NDEF 记录解析
// ---------------------------------------------------------------------------
function b64ToBytes(b64) {
  const s = String(b64 || '');
  if (!s) return new Uint8Array(0);
  try {
    if (typeof atob === 'function') {
      const bin = atob(s);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
      return out;
    }
  } catch (_) {}
  try {
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64'));
  } catch (_) {}
  return new Uint8Array(0);
}

function bytesToUtf8(bytes) {
  try {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch (_) {}
  let s = '';
  for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
  return s;
}

function bytesToHex(bytes, max = 64) {
  let s = '';
  const n = Math.min(bytes.length, max);
  for (let i = 0; i < n; i += 1) s += bytes[i].toString(16).padStart(2, '0');
  return s + (bytes.length > max ? '…' : '');
}

/** 解析 WSC TLV（big-endian type/len）：0x1045 SSID、0x1027 Network Key、0x1020 MAC */
export function parseWscBytes(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  let ssid = '';
  let password = '';
  let mac = '';
  let off = 0;
  while (off + 4 <= u8.length) {
    const type = (u8[off] << 8) | u8[off + 1];
    const len = (u8[off + 2] << 8) | u8[off + 3];
    off += 4;
    if (len < 0 || off + len > u8.length) break;
    const val = u8.subarray(off, off + len);
    if (type === 0x1045) ssid = bytesToUtf8(val).replace(/\0+$/g, '');
    else if (type === 0x1027) password = bytesToUtf8(val).replace(/\0+$/g, '');
    else if (type === 0x1020) mac = bytesToHex(val);
    off += len;
  }
  if (!ssid) return null;
  return { ssid, password, mac };
}

function decodeNdefText(bytes) {
  if (!bytes.length) return '';
  const status = bytes[0];
  const utf16 = !!(status & 0x80);
  let langLen = status & 0x3f;
  let off = 1 + langLen;
  if (off > bytes.length) off = bytes.length;
  const body = bytes.subarray(off);
  if (!utf16) return bytesToUtf8(body);
  let s = '';
  try {
    if (typeof TextDecoder !== 'undefined') {
      s = new TextDecoder('utf-16le', { fatal: false }).decode(body);
    }
  } catch (_) {}
  if (!s) {
    for (let i = 0; i + 1 < body.length; i += 2) s += String.fromCharCode(body[i] | (body[i + 1] << 8));
  }
  return s;
}

function tryParseAnyString(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  const direct = parseCameraPayload(s);
  if (direct) return direct;
  // 文本里可能夹带连接串（例如描述文字 + WIFI:...）
  const m = /(WIFI:[\s\S]*?;;|W01:[\s\S]*?;|CAMERA:IP:[^;\s]+(?:;PORT:\d+)?(?:;NAME:[^;\s]+)?)/i.exec(s);
  if (m) return parseCameraPayload(m[1]);
  return null;
}

/**
 * 解析 Sony 相机私有 NFC 记录 application/x-sony-pmm（ILCE-7C 实测）：
 * 00 01 00 01 | 10 10 00 00 13 "DIRECT-azE1:ILCE-7C" | 10 01 00 08 "DEMO1234"
 * 前 4 字节头，随后若干 TLV：0x1010=SSID、0x1001=密码；长度按 2 字节大端（SSID 条目中间有 1 字节保留）。
 * 为兼容不同固件，这里不硬编码固定偏移：先取第一个可打印 ASCII 串作为 SSID，
 * 再按 10 01 00 len 读密码，读不到就取后面的下一个可打印串。
 */
function parseSonyPmmBytes(bytes) {
  if (!bytes || bytes.length < 8) return null;
  const printable = (b) => b >= 0x20 && b <= 0x7e;
  const readRun = (from) => {
    let i = from;
    while (i < bytes.length && !printable(bytes[i])) i++;
    let j = i;
    while (j < bytes.length && printable(bytes[j])) j++;
    return { start: i, end: j, text: bytesToUtf8(bytes.subarray(i, j)).trim() };
  };
  const first = readRun(0);
  if (!first.text || first.text.length < 4) return null;
  let ssid = first.text;
  let password = '';
  const k = first.end;
  if (k + 4 <= bytes.length && bytes[k] === 0x10 && bytes[k + 1] === 0x01) {
    const len = ((bytes[k + 2] & 0xff) << 8) | (bytes[k + 3] & 0xff);
    const end = Math.min(bytes.length, k + 4 + len);
    if (len > 0 && end > k + 4) {
      password = bytesToUtf8(bytes.subarray(k + 4, end)).replace(/\0+$/g, '').trim();
    }
  }
  if (!password) {
    const second = readRun(first.end);
    password = second.text;
  }
  // 个别固件会把 SSID 写成非 DIRECT- 前缀；只要像 Wi-Fi SSID 就接受
  if (!ssid || /\s/.test(ssid)) return null;
  return { ssid, password };
}

/**
 * 解析原生读到的 NFC NDEF 记录。
 * @param {{records?:Array<{tnf?:number,type?:string,payload?:string,text?:string}>}|Array} payload
 * @returns {{parsed: object|null, records: Array<{type:string,tnf:number,len:number,hex:string,summary:string}>}}
 */
export function parseNfcRecords(payload) {
  const rawRecords = Array.isArray(payload) ? payload : ((payload && payload.records) || []);
  const summaries = [];
  let parsed = null;
  for (const rec of rawRecords) {
    if (!rec) continue;
    const type = String(rec.type || '').toLowerCase();
    const tnf = Number(rec.tnf || 0);
    const bytes = b64ToBytes(rec.payload || '');
    let summary = '';
    if (rec.text) summary = String(rec.text).trim();

    // 1) 标准 WSC（application/vnd.wfa.wsc）
    if (type.includes('wfa.wsc') && bytes.length) {
      const wsc = parseWscBytes(bytes);
      if (wsc) {
        summary = summary || `WSC SSID=${wsc.ssid} pass=${wsc.password ? '有' : '无'}`;
        if (!parsed) parsed = { kind: 'wifi', format: 'WSC', ssid: wsc.ssid, password: wsc.password || '', hidden: false, raw: 'NFC:WSC' };
      }
    }

    // 1b) Sony 相机私有 PMM 记录（application/x-sony-pmm）：ILCE-7C 的 NFC 里直接带 SSID/密码
    if (!parsed && type.includes('x-sony-pmm') && bytes.length) {
      const pmm = parseSonyPmmBytes(bytes);
      if (pmm) {
        summary = summary || `SonyPMM SSID=${pmm.ssid} pass=${pmm.password ? '有' : '无'}`;
        parsed = { kind: 'wifi', format: 'SONY-PMM', ssid: pmm.ssid, password: pmm.password || '', hidden: false, raw: 'NFC:SONY-PMM' };
      }
    }

    // 2) 文本记录（text/plain 等）或 URI 记录
    if (!parsed && bytes.length && (type.startsWith('text/') || type === '' || type === 't' || type === 'u' || type.startsWith('http'))) {
      let txt = '';
      if (type === 't' || type.startsWith('text/')) txt = decodeNdefText(bytes);
      else if (type === 'u') {
        // URI record：首字节是前缀码，直接尝试可靠后缀
        const tail = bytesToUtf8(bytes.subarray(1));
        txt = tail;
      } else {
        txt = bytesToUtf8(bytes);
      }
      const p = tryParseAnyString(txt) || tryParseAnyString(summary);
      if (p) parsed = p;
      if (!summary) summary = txt.replace(/\s+/g, ' ').slice(0, 80);
    }

    // 3) 任意记录 payload 里夹带 WSC/WIFI 文本
    if (!parsed && bytes.length) {
      const txt = bytesToUtf8(bytes);
      const p = tryParseAnyString(txt);
      if (p) parsed = p;
    }

    const asciiPreview = bytes.length ? bytesToUtf8(bytes).replace(/[^\x20-\x7e]/g, '.').slice(0, 60) : '';
    summaries.push({
      type: type || '(empty)',
      tnf,
      len: bytes.length,
      hex: bytesToHex(bytes, 64),
      ascii: asciiPreview,
      summary: summary || asciiPreview || `tnf=${tnf} type=${type || '-'} len=${bytes.length}`,
    });
  }
  return { parsed, records: summaries };
}

export const __test__ = { splitEscapedSegments, bytesToHex };