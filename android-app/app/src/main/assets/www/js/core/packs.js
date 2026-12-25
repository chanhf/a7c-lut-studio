// 本地 LUT 包仓库：内置示例包 + 用户导入（localStorage 持久化）
import { LutConfig } from '../config.js';
import { base64ToBytes, bytesToBase64, formatBytes } from './bytes.js';
import { parseZvlook } from './zvlook.js';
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
    const resp = await fetch(LutConfig.local.bundledPack);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const bytes = new Uint8Array(await resp.arrayBuffer());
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

export async function loadAllPacks({ reselect = false } = {}) {
  const packs = [];
  const bundled = await loadBundledPack();
  if (bundled) packs.push(bundled);
  packs.push(...loadStoredPacks());
  store.update({ packs }, { silent: true });
  if (reselect) store.ensureSelection();
  else store.ensureSelection();
  return packs;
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