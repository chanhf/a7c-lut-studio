// <lut-transfer-files> 传图 · 已下载（点开文件 / 删除文件 / 与手机「下载/A7CLUT」实际文件对账）
import {
  getDownloadRecords, clearDownloadRecords, mergeNativeDownloadFiles, removeDownloadRecord, getTransferState,
} from '../core/dlna.js';
import { hasNativeBridge, listNativeDownloads, openDownloadedFile, deleteDownloadedFile } from '../core/bridge.js';
import { logInfo, logWarn, logError } from '../core/logger.js';
import { esc, fmtSize, toast } from './ui.js';

function fmtDateTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function isRawRecord(r) {
  const fmt = String(r.fmt || '').toLowerCase();
  if (fmt === 'raw') return true;
  return /\.arw$/i.test(String(r.fileName || ''));
}

function canNativeFiles() {
  return hasNativeBridge() && typeof window.AndroidLut.listDownloads === 'function';
}

export class LutTransferFiles extends HTMLElement {
  connectedCallback() {
    if (this._inited) return;
    this._inited = true;
    this._confirmClear = false;
    this._confirmDel = new Map(); // 文件名 → 计时器
    this._busyDel = new Set();
    this._openBusy = new Set();
    this._syncing = false;
    this._lastSync = 0;
    this.innerHTML = `
      <section class="lut-panel lut-transfer-files">
        <div class="lut-panel-head">
          <div>
            <h2 class="lut-panel-title">已下载</h2>
            <p class="lut-panel-desc">手机「下载/A7CLUT」里的 JPG / RAW。点一行用系统应用打开（RAW 没有查看器时会调起「打开方式」），也可以单独删除文件。</p>
          </div>
          <div class="lut-row">
            <button type="button" class="lut-btn small" data-role="refresh">刷新</button>
            <button type="button" class="lut-btn small ghost" data-role="clear">清空记录</button>
          </div>
        </div>
        <div class="lut-status" data-role="summary"></div>
        <div class="lut-file-list" data-role="list"></div>
        <div class="lut-empty" data-role="empty">
          <p>还没有已下载的文件。</p>
          <button type="button" class="lut-btn primary" data-role="goGallery">去相机相册</button>
        </div>
      </section>
    `;
    this._els = {
      refresh: this.querySelector('[data-role="refresh"]'),
      clear: this.querySelector('[data-role="clear"]'),
      summary: this.querySelector('[data-role="summary"]'),
      list: this.querySelector('[data-role="list"]'),
      empty: this.querySelector('[data-role="empty"]'),
      goGallery: this.querySelector('[data-role="goGallery"]'),
    };
    this._els.goGallery.addEventListener('click', () => {
      this.dispatchEvent(new CustomEvent('a7clut:navigate', { bubbles: true, detail: { tab: 'transfer', sub: 'transfer-gallery' } }));
    });
    this._els.refresh.addEventListener('click', () => {
      this._syncNative(true);
      toast('已刷新「下载/A7CLUT」文件列表', 'ok');
    });
    this._els.clear.addEventListener('click', () => {
      const records = getDownloadRecords();
      if (!records.length) return;
      if (!this._confirmClear) {
        this._confirmClear = true;
        this._els.clear.textContent = '确认清空？';
        this._els.clear.classList.add('danger');
        setTimeout(() => {
          if (!this._confirmClear) return;
          this._confirmClear = false;
          if (this._els) {
            this._els.clear.textContent = '清空记录';
            this._els.clear.classList.remove('danger');
          }
        }, 3000);
        return;
      }
      this._confirmClear = false;
      this._els.clear.textContent = '清空记录';
      this._els.clear.classList.remove('danger');
      clearDownloadRecords();
      toast('已清空记录（不会删除手机里的文件；点「刷新」可重新读出实际文件）', 'ok', 3200);
      this._render();
    });
    this._els.list.addEventListener('click', (ev) => this._onListClick(ev));
    this._onTransfer = (ev) => {
      if (this._syncing) return;
      const reason = ev && ev.detail && ev.detail.reason;
      if (reason === 'records') {
        // 新下载完成：稍后与手机实际文件对账（MediaStore 索引可能有短暂延迟）
        clearTimeout(this._syncTimer);
        this._syncTimer = setTimeout(() => this._syncNative(false), 350);
        return;
      }
      this._render();
    };
    document.addEventListener('a7clut:transfer', this._onTransfer);
    this._onVisible = () => {
      if (!this._els) return;
      if (this.offsetParent === null) return; // 当前不在「已下载」二级页时不查
      this._syncNative(false);
    };
    document.addEventListener('a7clut:subpage-shown', this._onVisible);
    logInfo('transfer-files', 'mounted', `native=${canNativeFiles() ? 'yes' : 'no'}`);
    this._syncNative(false);
  }

  disconnectedCallback() {
    if (this._onTransfer) document.removeEventListener('a7clut:transfer', this._onTransfer);
    if (this._onVisible) document.removeEventListener('a7clut:subpage-shown', this._onVisible);
    clearTimeout(this._syncTimer);
  }

  /** 读取原生实际文件并与本地记录合并，确保手机里已有 RAW 也能显示出来 */
  _syncNative(force) {
    if (this._syncing) return;
    if (!canNativeFiles()) { this._render(); return; }
    const now = Date.now();
    if (!force && now - this._lastSync < 400) { this._render(); return; }
    this._lastSync = now;
    this._syncing = true;
    try {
      const files = listNativeDownloads();
      logInfo('transfer-files', 'sync', `native_files=${files.length}`);
      mergeNativeDownloadFiles(files);
    } catch (e) {
      logWarn('transfer-files', 'sync.fail', e.message || String(e));
    } finally {
      this._syncing = false;
    }
    this._render();
  }

  async _onListClick(ev) {
    const row = ev.target && ev.target.closest ? ev.target.closest('.lut-file-row') : null;
    if (!row) return;
    const name = row.dataset.name || '';
    const actEl = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
    const act = actEl ? actEl.dataset.act : 'row';
    if (!name) return;
    if (act === 'delete') {
      this._askDelete(name, row);
      return;
    }
    if (act === 'open' || act === 'row') {
      this._open(name, row);
    }
  }

  async _open(name, row) {
    if (this._openBusy.has(name)) return;
    this._openBusy.add(name);
    logInfo('transfer-files', 'open', name);
    if (!hasNativeBridge() || typeof window.AndroidLut.openDownload !== 'function') {
      this._openBusy.delete(name);
      toast('浏览器预览版不能直接打开手机文件，请在 App 内使用', 'info', 3000);
      return;
    }
    try {
      const r = await openDownloadedFile(name);
      if (r && r.ok) {
        if (r.message && r.message !== '已打开') toast(r.message, 'info', 2800);
      } else {
        toast((r && r.message) || `无法打开 ${name}`, 'error', 3500);
        logWarn('transfer-files', 'open.fail', `${name} ${(r && r.message) || ''}`);
      }
    } catch (e) {
      toast(`无法打开 ${name}：${e.message || e}`, 'error');
      logError('transfer-files', 'open.error', `${name} ${e.message || e}`);
    } finally {
      this._openBusy.delete(name);
    }
  }

  async _askDelete(name, row) {
    if (this._busyDel.has(name)) return;
    if (!this._confirmDel.has(name)) {
      const btn = row.querySelector('[data-act="delete"]');
      if (btn) {
        btn.textContent = '确认删除？';
        btn.classList.add('danger', 'is-armed');
      }
      row.classList.add('is-armed');
      const timer = setTimeout(() => {
        this._confirmDel.delete(name);
        const cur = this._els && this._els.list.querySelector(`.lut-file-row[data-name="${CSS.escape(name)}"]`);
        if (cur) {
          cur.classList.remove('is-armed');
          const b = cur.querySelector('[data-act="delete"]');
          if (b) { b.textContent = '删除'; b.classList.remove('danger', 'is-armed'); }
        }
      }, 3000);
      this._confirmDel.set(name, timer);
      return;
    }
    clearTimeout(this._confirmDel.get(name));
    this._confirmDel.delete(name);
    this._busyDel.add(name);
    const btn = row.querySelector('[data-act="delete"]');
    if (btn) { btn.disabled = true; btn.textContent = '删除中…'; }
    logInfo('transfer-files', 'delete', name);
    let r = null;
    try {
      if (hasNativeBridge() && typeof window.AndroidLut.deleteDownload === 'function') {
        r = await deleteDownloadedFile(name);
      } else {
        r = { ok: true, message: '仅移除记录' };
      }
    } catch (e) {
      r = { ok: false, message: e.message || String(e) };
    }
    this._busyDel.delete(name);
    const missing = r && !r.ok && /不存在|找不到|no such|not found/i.test(String(r.message || ''));
    if ((r && r.ok) || missing) {
      removeDownloadRecord(name);
      toast(r && r.ok ? `已删除文件 ${name}` : `文件本就不存在，已清理记录 ${name}`, 'ok', 3000);
      logInfo('transfer-files', 'delete.ok', name);
    } else {
      toast((r && r.message) || `删除 ${name} 失败`, 'error', 3500);
      logError('transfer-files', 'delete.fail', `${name} ${(r && r.message) || ''}`);
    }
    this._lastSync = 0;
    this._syncNative(true);
  }

  _render() {
    if (!this._els) return;
    const records = getDownloadRecords();
    const st = getTransferState();
    const native = canNativeFiles();
    const nRaw = records.filter(isRawRecord).length;
    const totalBytes = records.reduce((s, r) => s + Number(r.bytes || 0), 0);
    this._els.empty.hidden = records.length > 0;
    this._els.list.hidden = records.length === 0;
    this._els.clear.disabled = !records.length || st.downloadActive;
    this._els.summary.textContent = records.length
      ? `共 ${records.length} 个文件 · RAW ${nRaw} / JPG ${records.length - nRaw}${totalBytes ? ` · 合计 ${fmtSize(totalBytes)}` : ''}${native ? '' : '（浏览器预览：仅显示记录）'}`
      : (native ? '手机「下载/A7CLUT」里还没有文件' : '暂无下载记录');
    this._els.summary.className = `lut-status ${records.length ? 'is-ok' : ''}`.trim();
    this._els.list.innerHTML = records.map((r) => {
      const name = r.fileName || '未知文件';
      const isRaw = isRawRecord(r);
      return `<div class="lut-file-row" data-name="${esc(name)}" data-fmt="${isRaw ? 'raw' : 'jpg'}">
        <button type="button" class="lut-file-open" data-act="open" title="点开 ${esc(name)}">
          <span class="lut-file-icon ${isRaw ? 'raw' : 'jpg'}">${isRaw ? 'RAW' : 'JPG'}</span>
          <span class="lut-file-main">
            <span class="lut-file-name">${esc(name)}</span>
            <span class="lut-file-sub">${fmtSize(r.bytes || 0)}${r.time ? ` · ${esc(fmtDateTime(r.time))}` : ''}${r.path ? ` · ${esc(r.path)}` : ''}</span>
          </span>
        </button>
        <span class="lut-file-actions">
          <button type="button" class="lut-btn small" data-act="open">打开</button>
          <button type="button" class="lut-btn small ghost" data-act="delete">删除</button>
        </span>
      </div>`;
    }).join('');
  }
}
customElements.define('lut-transfer-files', LutTransferFiles);