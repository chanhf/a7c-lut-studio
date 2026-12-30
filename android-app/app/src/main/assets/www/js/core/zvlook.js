// ZVLOOK01 包解析器（v1 / v2），布局与上游 a7c_lut_studio/backend/bundle.py 对齐。
// v1: 20 B 头 + count × 2156 B entry + 4 B CRC32
// v2: 20 B 头 + count × 2204 B entry + 4 B CRC32
import { crc32 } from './crc32.js';
import { bytesToUtf8 } from './bytes.js';

const ENTRY_SIZES = { 1: 2156, 2: 2204 };
const MAX_LOOKS = 18;
const REFERENCE_T = [-32, -32, -32, -32, 128, 128, 128, 128];

function rotModel(d) {
  return [d[3], d[0], d[1], d[2], d[7], d[4], d[5], d[6]];
}

function readText(bytes, offset, fieldSize, limit, label) {
  let end = offset;
  while (end < offset + fieldSize && bytes[end] !== 0) end++;
  const raw = bytes.subarray(offset, end);
  if (raw.length < 1 || raw.length > limit) {
    throw new Error(`${label} 长度需为 1..${limit} 字节`);
  }
  let s;
  try {
    s = bytesToUtf8(raw);
  } catch (e) {
    throw new Error(`${label} 不是合法 UTF-8`);
  }
  if (!s.trim()) throw new Error(`${label} 为空`);
  return s;
}

const CODE_EXACT = {
  'zv1m2-st': 'ST', 'zv1m2-pt': 'PT', 'zv1m2-nt': 'NT', 'zv1m2-vv': 'VV',
  'zv1m2-vv2': 'VV2', 'zv1m2-fl': 'FL', 'sony-fl2': 'FL2', 'sony-fl3': 'FL3',
  'zv1m2-in': 'IN', 'zv1m2-sh': 'SH', 'fuji-provia': 'PRV', 'fuji-velvia': 'VLV',
  'fuji-astia': 'AST', 'fuji-cc': 'CC', 'fuji-nc': 'NC', 'fuji-nn': 'NN',
  'fuji-reala': 'RLA', 'fuji-pnhi': 'PNH', 'fuji-pnstd': 'PNS', 'fuji-eterna': 'ETR',
  'fuji-ebb': 'EBB', 'fuji-acros': 'ACR',
};
const CODE_PREFIXES = [
  'zv1m2-', 'sony-', 'fuji-', 'kodak-', 'ricoh-gr-', 'ricoh-', 'leica-', 'cinestill-',
  'agfa-', 'ilford-', 'nikon-', 'canon-',
];

export function makeLookCode(id) {
  if (!id) return 'LUT';
  const low = String(id).toLowerCase();
  if (CODE_EXACT[low]) return CODE_EXACT[low];
  let rest = String(id);
  for (const prefix of CODE_PREFIXES) {
    if (low.startsWith(prefix)) {
      rest = String(id).slice(prefix.length);
      break;
    }
  }
  let buf = '';
  for (const ch of rest.toUpperCase()) {
    if ((ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch === '+') {
      buf += ch;
      if (buf.length === 4) break;
    }
  }
  return buf.length >= 2 ? buf : 'LUT';
}

function parseEntry(bytes, version, slot) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const expected = ENTRY_SIZES[version];
  if (bytes.length !== expected) throw new Error(`entry 长度 ${bytes.length} != ${expected}`);
  const bodyLen = expected - 4;
  const storedCrc = dv.getUint32(bodyLen, true);
  if (crc32(bytes, 0, bodyLen) !== storedCrc) throw new Error('entry CRC 校验失败');

  const id = readText(bytes, 0, 32, 31, 'id');
  const name = readText(bytes, 32, 64, 63, 'name');
  const revision = dv.getUint32(96, true);
  const flags = dv.getUint32(100, true);
  if (flags > 3) throw new Error(`flags 非法：${flags}`);
  const gridEnabled = (flags & 1) !== 0;
  const isV2 = (flags & 2) !== 0;
  if (isV2 !== (version === 2)) throw new Error(`flags.is_v2=${isV2} 与包版本 ${version} 不一致`);

  const contrast = dv.getInt8(104);
  const highlights = dv.getInt8(105);
  const shadows = dv.getInt8(106);
  const saturation = dv.getInt8(107);
  const fade = dv.getUint8(108);
  const strength10 = dv.getUint8(109);
  if (contrast < -9 || contrast > 9 || highlights < -9 || highlights > 9 ||
      shadows < -9 || shadows > 9 || saturation < -9 || saturation > 9 ||
      fade < 0 || fade > 9 || strength10 < 1 || strength10 > 10) {
    throw new Error('defaults 超出范围');
  }

  const matrix = [];
  for (let i = 0; i < 9; i++) {
    const v = dv.getInt16(112 + i * 2, true);
    if (v < -4096 || v > 4096) throw new Error(`matrix[${i}]=${v} 超出 [-4096,4096]`);
    matrix.push(v);
  }

  let coef8;
  if (version === 1) {
    const raw = [];
    for (let i = 0; i < 8; i++) raw.push(dv.getInt16(132 + i * 2, true));
    if (raw.some((v) => v < -256 || v > 255)) throw new Error('coef 超出范围');
    coef8 = rotModel(raw);
  } else {
    const baseDev = [];
    for (let i = 0; i < 8; i++) baseDev.push(dv.getInt16(2152 + i * 2, true));
    const baseModel = rotModel(baseDev);
    coef8 = baseModel.map((v, i) => v + REFERENCE_T[i]);
  }

  const gamma96 = [];
  let prev = 0;
  for (let i = 0; i < 96; i++) {
    const v = dv.getUint32(148 + i * 4, true);
    if (v > 1023) throw new Error(`gamma96[${i}]=${v} 超出 [0,1023]`);
    if (i > 0 && v < prev) throw new Error(`gamma96 在 ${i} 处非单调`);
    prev = v;
    gamma96.push(v);
  }

  const grid1620 = [];
  if (gridEnabled) {
    for (let i = 0; i < 405; i++) {
      const w = dv.getUint32(532 + i * 4, true);
      if ((w & ~0x007F7F7F) !== 0) throw new Error(`grid_1620[${i}] 保留位非 0`);
      grid1620.push(w >>> 0);
    }
  }

  return {
    slot,
    id,
    name,
    revision,
    gridEnabled,
    isV2,
    matrix,
    coef8,
    gamma96,
    grid1620,
    defaults: { contrast, highlights, shadows, saturation, fade, strength10 },
    code: makeLookCode(id),
    hasGrid: gridEnabled && grid1620.length === 405,
  };
}

export function parseZvlook(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 24) throw new Error('包过短（至少 24 字节）');
  const magic = String.fromCharCode(...bytes.subarray(0, 8));
  if (magic !== 'ZVLOOK01') throw new Error('magic 不是 ZVLOOK01');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = dv.getUint32(8, true);
  if (!ENTRY_SIZES[version]) throw new Error(`不支持的包版本 ${version}`);
  const count = dv.getUint32(12, true);
  const entrySize = dv.getUint32(16, true);
  if (entrySize !== ENTRY_SIZES[version]) {
    throw new Error(`entry_size ${entrySize} 与版本 ${version} 不匹配`);
  }
  if (count < 1 || count > MAX_LOOKS) throw new Error(`look 数 ${count} 超出 1..${MAX_LOOKS}`);
  const expected = 20 + count * entrySize + 4;
  if (bytes.length !== expected) throw new Error(`包长度 ${bytes.length} != ${expected}`);
  const storedCrc = dv.getUint32(bytes.length - 4, true);
  if (crc32(bytes, 0, bytes.length - 4) !== storedCrc) throw new Error('整包 CRC32 校验失败');

  const entries = [];
  const seen = new Set();
  for (let i = 0; i < count; i++) {
    const start = 20 + i * entrySize;
    try {
      const entry = parseEntry(bytes.subarray(start, start + entrySize), version, i + 1);
      if (seen.has(entry.id)) throw new Error(`look id 重复：${entry.id}`);
      seen.add(entry.id);
      entries.push(entry);
    } catch (e) {
      throw new Error(`第 ${i + 1} 槽: ${e.message}`);
    }
  }
  return { version, entrySize, count, entries, size: bytes.length };
}

/**
 * 交换包内相邻/指定两个 Look 槽位，返回重算整包 CRC 后的新字节。
 * 单条 entry 的 CRC 是槽位内部校验，整条搬移后保持不变；只更新整包末尾 CRC。
 */
export function swapZvlookEntries(input, aIndex, bIndex) {
  const src = input instanceof Uint8Array ? input : new Uint8Array(input);
  const parsed = parseZvlook(src);
  if (!Number.isInteger(aIndex) || !Number.isInteger(bIndex) ||
      aIndex < 0 || bIndex < 0 || aIndex >= parsed.count || bIndex >= parsed.count) {
    throw new Error('Look 槽位超出范围');
  }
  if (aIndex === bIndex) return src.slice();
  const out = src.slice();
  const stride = parsed.entrySize;
  const aStart = 20 + aIndex * stride;
  const bStart = 20 + bIndex * stride;
  const tmp = out.slice(aStart, aStart + stride);
  out.copyWithin(aStart, bStart, bStart + stride);
  out.set(tmp, bStart);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  dv.setUint32(out.length - 4, crc32(out, 0, out.length - 4), true);
  // 立即重新解析，确保换位后的包仍通过全部校验且槽位重排正确。
  parseZvlook(out);
  return out;
}

/**
 * 移除包内指定 Look（曲线），重写 count 并重算整包 CRC，返回新字节。
 * 包格式要求至少保留 1 条 Look，删除最后一条会抛出错误。
 */
export function removeZvlookEntry(input, index) {
  const src = input instanceof Uint8Array ? input : new Uint8Array(input);
  const parsed = parseZvlook(src);
  if (!Number.isInteger(index) || index < 0 || index >= parsed.count) {
    throw new Error('Look 槽位超出范围');
  }
  if (parsed.count <= 1) {
    const err = new Error('包内至少保留 1 条曲线，不能删除最后一条');
    err.code = 'last_look';
    throw err;
  }
  const stride = parsed.entrySize;
  const out = new Uint8Array(src.length - stride);
  out.set(src.subarray(0, 20), 0);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  dv.setUint32(12, parsed.count - 1, true);
  const cut = 20 + index * stride;
  out.set(src.subarray(20, cut), 20);
  out.set(src.subarray(cut + stride, src.length - 4), cut);
  dv.setUint32(out.length - 4, crc32(out, 0, out.length - 4), true);
  // 删除后立即重新解析，确保剩余槽位、长度与 CRC 全部合法。
  parseZvlook(out);
  return out;
}