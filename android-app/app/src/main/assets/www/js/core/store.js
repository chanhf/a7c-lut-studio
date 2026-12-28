// 全局状态 + localStorage 持久化（组件之间通过 store 共享选中项/强度/设置）
import { LutConfig } from '../config.js';

function readString(key, fallback = '') {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v;
  } catch (_) {
    return fallback;
  }
}

function readNumber(key, fallback) {
  const v = parseFloat(readString(key, ''));
  return Number.isFinite(v) ? v : fallback;
}

function readBool(key, fallback) {
  const v = readString(key, '');
  if (v === '1' || v === 'true') return true;
  if (v === '0' || v === 'false') return false;
  return fallback;
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch (_) {
    return fallback;
  }
}

function write(key, value) {
  try {
    if (value === null || value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, String(value));
  } catch (_) {}
}

class LutStore extends EventTarget {
  constructor() {
    super();
    const storedLibraryUrl = readString(LutConfig.storage.libraryUrl, '');
    const legacyUrls = Array.isArray(LutConfig.legacyLibraryUrls) ? LutConfig.legacyLibraryUrls : [];
    this.libraryUrl = (!storedLibraryUrl || legacyUrls.includes(storedLibraryUrl))
      ? LutConfig.defaultLibraryUrl
      : storedLibraryUrl;
    if (storedLibraryUrl && storedLibraryUrl !== this.libraryUrl) write(LutConfig.storage.libraryUrl, this.libraryUrl);
    this.strength = Math.max(0, Math.min(1, readNumber(LutConfig.storage.strength, LutConfig.preview.defaultStrength)));
    // 原图对比只作为本次会话的临时查看状态，不跨重启保留，避免重开后误以为 LUT/强度不生效
    this.compare = false;
    this.split = 0.5;
    const sel = readJson(LutConfig.storage.selection, {});
    this.selectedPackId = sel.packId || null;
    this.selectedLookSlot = Number(sel.slot || 0) || 1;

    const cam = readJson(LutConfig.storage.camera, {});
    this.camera = {
      ip: cam.ip || LutConfig.camera.defaultIp,
      port: Number(cam.port) || LutConfig.camera.defaultPort,
      token: cam.token || '',
    };
    this.cameraConnected = false;
    this.cameraInfo = null;
    this.cameraPacks = [];
    this.cameraActive = '';
    this.packs = [];
    this.library = { loading: false, loaded: false, title: '', packs: [], error: '', indexUrl: '' };
  }

  update(patch, { silent = false } = {}) {
    if (!patch) return;
    Object.assign(this, patch);
    this.dispatchEvent(new CustomEvent('change', { detail: patch }));
    if (!silent) this._persist(patch);
  }

  _persist(patch) {
    if ('libraryUrl' in patch) write(LutConfig.storage.libraryUrl, this.libraryUrl);
    if ('strength' in patch) write(LutConfig.storage.strength, this.strength);
    if ('compare' in patch) write(LutConfig.storage.compare, '');
    if ('selectedPackId' in patch || 'selectedLookSlot' in patch) {
      write(LutConfig.storage.selection, JSON.stringify({
        packId: this.selectedPackId,
        slot: this.selectedLookSlot,
      }));
    }
    if ('camera' in patch) {
      write(LutConfig.storage.camera, JSON.stringify(this.camera));
    }
  }

  subscribe(fn) {
    const handler = (e) => fn(this, e.detail || {});
    this.addEventListener('change', handler);
    return () => this.removeEventListener('change', handler);
  }

  selectLook(packId, slot) {
    const patch = { selectedPackId: packId, selectedLookSlot: Number(slot) || 1 };
    // 切包/换 Look 时自动退出原图对比，确保选中的新 LUT 立即显示
    if (this.compare) patch.compare = false;
    this.update(patch);
  }

  selectPack(packId) {
    if (!packId) return;
    const pack = (this.packs || []).find((p) => p.id === packId);
    if (!pack || !pack.entries || !pack.entries.length) return;
    const keep = pack.entries.some((e) => e.slot === Number(this.selectedLookSlot));
    this.selectLook(pack.id, keep ? this.selectedLookSlot : pack.entries[0].slot);
  }

  getSelected() {
    const pack = (this.packs || []).find((p) => p.id === this.selectedPackId) || null;
    if (!pack || !pack.entries || !pack.entries.length) return { pack: null, look: null };
    let look = pack.entries.find((e) => e.slot === Number(this.selectedLookSlot));
    if (!look) look = pack.entries[0];
    return { pack, look };
  }

  ensureSelection() {
    const packs = this.packs || [];
    if (!packs.length) return;
    const cur = packs.find((p) => p.id === this.selectedPackId);
    if (!cur || !cur.entries || !cur.entries.some((e) => e.slot === Number(this.selectedLookSlot))) {
      const first = packs[0];
      this.selectLook(first.id, first.entries && first.entries.length ? first.entries[0].slot : 1);
    }
  }

  saveCamera() {
    write(LutConfig.storage.camera, JSON.stringify(this.camera));
  }
}

export const store = new LutStore();