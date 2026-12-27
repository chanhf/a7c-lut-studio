// 预览图资源：内置 ARW 预解码 camera-linear（monitor.raw）与自定义预览图（localStorage）。
import { LutConfig } from '../config.js';

export const MONITOR_MAGIC = 'ZVCRAW01';

/**
 * 解析 ZVCRAW01 资源：20 字节头 + int16 LE 线性 RGB（值 = round(linear * 16383)）。
 * flags=0：16-bit 样本交错存放；flags=1：字节平面重排（全部高字节在前、全部低字节在后，无损、更易压缩）。
 * @param {ArrayBuffer} buffer
 * @returns {{width:number,height:number,linear:Float32Array}}
 */
export function decodeZvcRawSamples(buffer, flags, count) {
  if (flags === 0) return new Uint16Array(buffer, 20, count);
  const bytes = new Uint8Array(buffer);
  const hi = 20;
  const lo = 20 + count;
  const out = new Uint16Array(count);
  for (let i = 0; i < count; i += 1) out[i] = (bytes[hi + i] << 8) | bytes[lo + i];
  return out;
}

export function parseMonitorRaw(buffer) {
  if (!buffer || buffer.byteLength < 20) throw new Error('camera-linear 预览图数据为空');
  const head = new Uint8Array(buffer, 0, 8);
  let magic = '';
  for (let i = 0; i < 8; i++) magic += String.fromCharCode(head[i]);
  if (magic !== MONITOR_MAGIC) throw new Error(`预览图格式不正确（magic=${magic}）`);
  const dv = new DataView(buffer);
  const width = dv.getUint32(8, true);
  const height = dv.getUint32(12, true);
  const flags = dv.getUint32(16, true);
  if (!width || !height || width > 4096 || height > 4096) throw new Error('预览图尺寸异常');
  if (flags !== 0 && flags !== 1) throw new Error(`不支持的预览图格式 flags=${flags}`);
  const count = width * height * 3;
  const expected = 20 + count * 2;
  if (buffer.byteLength < expected) throw new Error('camera-linear 预览图数据不完整');
  const u16 = decodeZvcRawSamples(buffer, flags, count);
  const linear = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const v = u16[i];
    linear[i] = (v >= 0x8000 ? v - 0x10000 : v) / 16383.0;
  }
  return { width, height, linear };
}

export async function fetchMonitorBuffer(url) {
  const resp = await fetch(url, { cache: 'no-store' });
  if (!resp.ok) throw new Error(`加载内置 camera-linear 预览图失败：HTTP ${resp.status}`);
  const buffer = await resp.arrayBuffer();
  if (!buffer || buffer.byteLength < 20) throw new Error('camera-linear 预览图数据为空');
  const head = new Uint8Array(buffer, 0, 8);
  let magic = '';
  for (let i = 0; i < 8; i++) magic += String.fromCharCode(head[i]);
  if (magic !== MONITOR_MAGIC) throw new Error(`预览图格式不正确（magic=${magic}）`);
  const dv = new DataView(buffer);
  const width = dv.getUint32(8, true);
  const height = dv.getUint32(12, true);
  const flags = dv.getUint32(16, true);
  if (!width || !height || width > 8192 || height > 8192) throw new Error('预览图尺寸异常');
  if (flags !== 0 && flags !== 1) throw new Error(`不支持的预览图格式 flags=${flags}`);
  const expected = 20 + width * height * 3 * 2;
  if (buffer.byteLength < expected) throw new Error('camera-linear 预览图数据不完整');
  return { width, height, flags, buffer };
}

export async function fetchBuiltinLinear(url = LutConfig.preview.linearAsset) {
  const data = await fetchMonitorBuffer(url);
  return parseMonitorRaw(data.buffer);
}

export function getCustomMonitor() {
  try {
    const dataUrl = localStorage.getItem(LutConfig.monitor.storageKey);
    if (!dataUrl) return null;
    const name = localStorage.getItem(LutConfig.monitor.nameKey) || '自定义预览图';
    return { dataUrl, name };
  } catch (_) {
    return null;
  }
}

export function saveCustomMonitor(dataUrl, name) {
  try {
    localStorage.setItem(LutConfig.monitor.storageKey, dataUrl);
    localStorage.setItem(LutConfig.monitor.nameKey, String(name || '自定义预览图'));
    return true;
  } catch (e) {
    throw new Error(`保存自定义预览图失败（本地存储空间不足？）：${e.message || e}`);
  }
}

export function clearCustomMonitor() {
  try {
    localStorage.removeItem(LutConfig.monitor.storageKey);
    localStorage.removeItem(LutConfig.monitor.nameKey);
  } catch (_) {}
}

export function loadImageFromSrc(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('预览图解码失败'));
    img.src = src;
  });
}

/**
 * 把用户选择的任意大小图片压成适合本地保存的 JPEG dataURL：
 * 优先保持 maxStoredSide，超出本地存储预算时先降质量、再逐步缩小尺寸，不再直接报错拒绝。
 * @param {Uint8Array} bytes
 * @returns {Promise<{dataUrl:string,width:number,height:number}>}
 */
export async function preprocessMonitorImage(bytes) {
  const blob = new Blob([bytes], { type: 'image/*' });
  const objUrl = URL.createObjectURL(blob);
  let img;
  try {
    img = await loadImageFromSrc(objUrl);
  } catch (e) {
    URL.revokeObjectURL(objUrl);
    throw new Error('无法读取这张图片，请换成 JPG / PNG / WebP');
  }
  try {
    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    if (!sw || !sh) throw new Error('图片尺寸无效');
    const maxStored = LutConfig.monitor.maxDataUrlBytes;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    let side = LutConfig.monitor.maxStoredSide;
    let last = null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const scale = Math.min(1, side / Math.max(sw, sh));
      const w = Math.max(1, Math.round(sw * scale));
      const h = Math.max(1, Math.round(sh * scale));
      canvas.width = w;
      canvas.height = h;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);
      let quality = LutConfig.monitor.jpegQuality;
      let dataUrl = canvas.toDataURL('image/jpeg', quality);
      while (dataUrl.length > maxStored && quality > 0.45) {
        quality -= 0.08;
        dataUrl = canvas.toDataURL('image/jpeg', quality);
      }
      last = { dataUrl, width: w, height: h };
      if (dataUrl.length <= maxStored) return last;
      side = Math.max(320, Math.round(side * 0.8));
    }
    return last;
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}