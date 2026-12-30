// 本地 LUT 包仓库：内置示例包 + 用户导入（localStorage 持久化）
import { LutConfig } from '../config.js';
import { base64ToBytes, bytesToBase64, formatBytes } from './bytes.js';
import { parseZvlook, swapZvlookEntries, removeZvlookEntry } from './zvlook.js';
import { store } from './store.js';

const BUNDLED_ID = 'builtin:default-18';
let bundledCache = null;

function sanitizeStem(name) {
  let s = String(name || '').trim();
  s = s.replace(/\.bin$/i, '');
  s = s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  if (!s) s = `pack_${Date.now() % 100000}`;
  return s;
}

function keyOf(stem) {
  return LutConfig.local.storagePrefix + encodeURIComponent(stem);
}

function decodeStemFromKey(key) {
  const raw = key.slice(LutConfig.local.storagePrefix.length);
  try {
    return decodeURIComponent(raw);
  } catch (_) {
    return raw;
  }
}

async function loadBundledPack() {
  if (bundledCache) return bundledCache;
  try {
    let bytes = null;
    // 内置包也可在 App 内调整包内 Look 顺序；覆盖字节单独存放，不污染本地导入包列表。
    try {
      const b64 = localStorage.getItem(LutConfig.local.builtinOverrideKey || 'a7clut.builtinPack.v1');
      if (b64) bytes = base64ToBytes(b64);
    } catch (_) {}
    if (!bytes || !bytes.length) {
      const resp = await fetch(LutConfig.local.bundledPack);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      bytes = new Uint8Array(await resp.arrayBuffer());
    }
    const data = parseZvlook(bytes);
    bundledCache = {
      id: BUNDLED_ID,
      name: LutConfig.local.bundledName,
      fileName: 'default-18.bin',
      source: 'builtin',
      bytes,
      size: bytes.length,
      version: data.version,
      count: data.count,
      entries: data.entries,
      valid: true,
      error: '',
    };
    return bundledCache;
  } catch (e) {
    console.warn('bundled pack load failed', e);
    return null;
  }
}

function loadStoredPacks() {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(LutConfig.local.storagePrefix)) continue;
      const stem = decodeStemFromKey(key);
      try {
        const b64 = localStorage.getItem(key) || '';
        const bytes = base64ToBytes(b64);
        const data = parseZvlook(bytes);
        out.push({
          id: `local:${stem}`,
          name: stem,
          fileName: `${stem}.bin`,
          source: 'local',
          bytes,
          size: bytes.length,
          version: data.version,
          count: data.count,
          entries: data.entries,
          valid: true,
          error: '',
        });
      } catch (e) {
        out.push({
          id: `local:${stem}`,
          name: stem,
          fileName: `${stem}.bin`,
          source: 'local',
          bytes: new Uint8Array(0),
          size: 0,
          version: 0,
          count: 0,
          entries: [],
          valid: false,
          error: e.message || String(e),
        });
      }
    }
  } catch (_) {}
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

function readPackOrder() {
  try {
    const raw = localStorage.getItem(LutConfig.local.orderKey) || '[]';
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.map(String).filter(Boolean) : [];
  } catch (_) {
    return [];
  }
}

function writePackOrder(ids) {
  try {
    localStorage.setItem(LutConfig.local.orderKey, JSON.stringify(ids));
  } catch (_) {}
}

function applyPackOrder(packs) {
  const order = readPackOrder();
  if (!order.length) return packs;
  const rank = new Map(order.map((id, i) => [id, i]));
  return packs
    .map((p, i) => ({ p, i }))
    .sort((a, b) => {
      const ra = rank.has(a.p.id) ? rank.get(a.p.id) : 1e6 + a.i;
      const rb = rank.has(b.p.id) ? rank.get(b.p.id) : 1e6 + b.i;
      return ra - rb;
    })
    .map((x) => x.p);
}

export function movePackOrder(id, delta) {
  const cur = (store.packs || []).map((p) => p.id);
  const i = cur.indexOf(id);
  const j = i + (delta < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= cur.length) return false;
  const next = cur.slice();
  const tmp = next[i];
  next[i] = next[j];
  next[j] = tmp;
  writePackOrder(next);
  store.update({ packs: applyPackOrder(store.packs.slice()) }, { silent: true });
  return true;
}

/** 调整包内相邻 Look 顺序；本地包写回本地存储，内置包写独立覆盖。不触碰相机。 */
export async function moveLookOrder(id, slot, delta) {
  const pack = (store.packs || []).find((p) => p.id === id);
  if (!pack || !pack.valid) return null;
  const from = Number(slot) - 1;
  const to = from + (delta < 0 ? -1 : 1);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || to >= pack.count) {
    return null;
  }
  const oldBytes = getPackBytes(pack);
  const nextBytes = swapZvlookEntries(oldBytes, from, to);
  const selectedLook = (store.selectedPackId === id)
    ? (pack.entries || []).find((e) => e.slot === Number(store.selectedLookSlot))
    : null;
  try {
    if (pack.source === 'local') {
      localStorage.setItem(keyOf(pack.name), bytesToBase64(nextBytes));
    } else if (pack.source === 'builtin') {
      localStorage.setItem(LutConfig.local.builtinOverrideKey || 'a7clut.builtinPack.v1',
        bytesToBase64(nextBytes));
      bundledCache = null;
    } else {
      return null;
    }
  } catch (e) {
    throw new Error(`保存 Look 顺序失败（存储空间不足？）：${e.message || e}`);
  }
  await loadAllPacks();
  const nextPack = (store.packs || []).find((p) => p.id === id) || null;
  if (nextPack && selectedLook) {
    const moved = nextPack.entries.find((e) => e.id === selectedLook.id);
    if (moved) store.selectLook(nextPack.id, moved.slot);
  }
  return nextPack;
}

/** 删除包内单条曲线；本地包写回本地存储，内置包写独立覆盖。不触碰相机。 */
export async function removeLookFromPack(id, slot) {
  const pack = (store.packs || []).find((p) => p.id === id);
  if (!pack || !pack.valid) return null;
  const index = Number(slot) - 1;
  if (!Number.isInteger(index) || index < 0 || index >= pack.count) return null;
  if (pack.count <= 1) {
    const err = new Error('包内至少保留 1 条曲线，不能删除最后一条');
    err.code = 'last_look';
    throw err;
  }
  const removed = pack.entries[index];
  const oldBytes = getPackBytes(pack);
  const nextBytes = removeZvlookEntry(oldBytes, index);
  const packSelected = store.selectedPackId === id;
  const selectedLook = packSelected
    ? (pack.entries || []).find((e) => e.slot === Number(store.selectedLookSlot))
    : null;
  try {
    if (pack.source === 'local') {
      localStorage.setItem(keyOf(pack.name), bytesToBase64(nextBytes));
    } else if (pack.source === 'builtin') {
      localStorage.setItem(LutConfig.local.builtinOverrideKey || 'a7clut.builtinPack.v1',
        bytesToBase64(nextBytes));
      bundledCache = null;
    } else {
      return null;
    }
  } catch (e) {
    throw new Error(`保存删除结果失败（存储空间不足？）：${e.message || e}`);
  }
  await loadAllPacks();
  const nextPack = (store.packs || []).find((p) => p.id === id) || null;
  if (nextPack && packSelected) {
    if (selectedLook && selectedLook.id !== removed.id) {
      const kept = nextPack.entries.find((e) => e.id === selectedLook.id);
      if (kept) store.selectLook(nextPack.id, kept.slot);
    } else if (nextPack.entries.length) {
      store.selectLook(nextPack.id, Math.min(Number(slot) || 1, nextPack.entries.length));
    }
  }
  return { pack: nextPack, removed };
}

export async function loadAllPacks({ reselect = false } = {}) {  const packs = [];
  const bundled = await loadBundledPack();
  if (bundled) packs.push(bundled);
  packs.push(...loadStoredPacks());
  store.update({ packs: applyPackOrder(packs) }, { silent: true });
  if (reselect) store.ensureSelection();
  else store.ensureSelection();
  return store.packs;
}

export async function importPackBytes(fileName, inputBytes, { overwrite = false } = {}) {
  const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
  if (bytes.length > LutConfig.local.maxPackBytes) {
    throw new Error(`文件超过 ${formatBytes(LutConfig.local.maxPackBytes)} 上限`);
  }
  const data = parseZvlook(bytes); // 校验失败直接抛错，不落盘
  const stem = sanitizeStem(fileName);
  const key = keyOf(stem);
  let existed = false;
  try {
    existed = localStorage.getItem(key) !== null;
  } catch (_) {}
  if (existed && !overwrite) {
    const err = new Error(`已存在同名本地包「${stem}」，需要确认覆盖`);
    err.code = 'exists';
    err.stem = stem;
    err.bytes = bytes;
    throw err;
  }
  try {
    localStorage.setItem(key, bytesToBase64(bytes));
  } catch (e) {
    throw new Error(`保存本地包失败（存储空间不足？）：${e.message || e}`);
  }
  await loadAllPacks();
  const pack = store.packs.find((p) => p.id === `local:${stem}`);
  if (pack && pack.entries.length) store.selectLook(pack.id, pack.entries[0].slot);
  return { pack, data, overwritten: existed };
}

export function removeLocalPack(id) {
  if (!id || !id.startsWith('local:')) return false;
  const stem = id.slice('local:'.length);
  try {
    localStorage.removeItem(keyOf(stem));
  } catch (_) {
    return false;
  }
  const order = readPackOrder();
  if (order.includes(id)) writePackOrder(order.filter((x) => x !== id));
  return true;
}

export function getPackStem(pack) {
  if (!pack) return 'pack';
  // 优先用原始文件名（内置包为 default-18.bin），避免把中文显示名上传到相机 SD 卡
  if (pack.fileName) return sanitizeStem(pack.fileName);
  return sanitizeStem(pack.name || 'pack');
}

export function getPackBytes(pack) {
  if (!pack) return new Uint8Array(0);
  if (pack.bytes && pack.bytes.length) return pack.bytes;
  if (pack.source === 'local') {
    try {
      return base64ToBytes(localStorage.getItem(keyOf(pack.name)) || '');
    } catch (_) {}
  }
  return new Uint8Array(0);
}

export function isBundledPack(pack) {
  return !!pack && pack.id === BUNDLED_ID;
}