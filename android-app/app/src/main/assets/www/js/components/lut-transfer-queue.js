// <lut-transfer-queue> 传图 · 下载任务（本轮/正在进行的 DLNA 下载进度）
import { transferState, getTransferState, isDownloading, clearSelection } from '../core/dlna.js';
import { esc, fmtSize, toast } from './ui.js';

const STATUS_LABEL = {
  pending: '等待中',
  downloading: '下载中',
  done: '已完成',
  error: '失败',
};

function fmtTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export class LutTransferQueue extends HTMLElement {
  connectedCallback() {
    if (this._inited) return;
    this._inited = true;
    this.innerHTML = `
      <section class="lut-panel lut-transfer-queue">
        <div class="lut-panel-head">
          <div>
            <h2 class="lut-panel-title">下载任务</h2>
            <p class="lut-panel-desc">下载进度与结果；文件保存在手机「下载/A7CLUT」目录。</p>
          </div>
          <button type="button" class="lut-btn small ghost" data-role="clearList">清空列表</button>
        </div>
        <div class="lut-status" data-role="summary">暂无下载任务</div>
        <div class="lut-dl-list" data-role="list"></div>
        <div class="lut-empty" data-role="empty">
          <p>还没有下载任务。去「相机相册」选择照片并下载 JPG / RAW。</p>
          <button type="button" class="lut-btn primary" data-role="goGallery">去相机相册</button>
        </div>
      </section>
    `;
    this._els = {
      summary: this.querySelector('[data-role="summary"]'),
      list: this.querySelector('[data-role="list"]'),
      empty: this.querySelector('[data-role="empty"]'),
      clearList: this.querySelector('[data-role="clearList"]'),
      goGallery: this.querySelector('[data-role="goGallery"]'),
    };
    this._els.clearList.addEventListener('click', () => {
      if (transferState.downloadActive) {
        toast('下载进行中，完成后再清空列表', 'info');
        return;
      }
      transferState.downloads = [];
      this._render();
    });
    this._els.goGallery.addEventListener('click', () => {
      this.dispatchEvent(new CustomEvent('a7clut:navigate', { bubbles: true, detail: { tab: 'transfer', sub: 'transfer-gallery' } }));
    });
    this._onTransfer = () => this._render();
    document.addEventListener('a7clut:transfer', this._onTransfer);
    this._render();
  }

  disconnectedCallback() {
    if (this._onTransfer) document.removeEventListener('a7clut:transfer', this._onTransfer);
  }

  _render() {
    if (!this._els) return;
    const st = getTransferState();
    const list = st.downloads || [];
    this._els.empty.hidden = list.length > 0;
    this._els.list.hidden = list.length === 0;
    this._els.clearList.disabled = !list.length || st.downloadActive;
    const active = list.filter((d) => d.status === 'pending' || d.status === 'downloading').length;
    const done = list.filter((d) => d.status === 'done').length;
    const errs = list.filter((d) => d.status === 'error').length;
    if (st.downloadActive) {
      this._els.summary.textContent = `正在下载 · 进行中 ${active} · 已完成 ${done}${errs ? ` · 失败 ${errs}` : ''}`;
      this._els.summary.className = 'lut-status is-busy';
    } else if (list.length) {
      this._els.summary.textContent = `本轮共 ${list.length} 个任务：已完成 ${done}${errs ? ` · 失败 ${errs}` : ''}`;
      this._els.summary.className = `lut-status ${errs ? 'is-busy' : 'is-ok'}`;
    } else {
      this._els.summary.textContent = '暂无下载任务';
      this._els.summary.className = 'lut-status';
    }
    this._els.list.innerHTML = list.map((d) => {
      const pct = d.status === 'done' ? 100
        : d.status === 'error' ? 100
          : (d.total > 0 ? Math.min(99, Math.round(d.got / d.total * 100)) : (d.got > 0 ? 8 : 2));
      const sizeText = d.status === 'done'
        ? fmtSize(d.bytes || d.got || 0)
        : (d.total ? `${fmtSize(d.got)} / ${fmtSize(d.total)}` : (d.got ? fmtSize(d.got) : '—'));
      return `<div class="lut-dl-row ${esc(d.status)}" data-id="${esc(d.id)}">
        <div class="lut-dl-top">
          <span class="lut-dl-name">${esc(d.fileName || d.stem)}</span>
          <span class="lut-dl-tag ${esc(d.fmt)}">${d.fmt === 'raw' ? 'RAW' : 'JPG'}</span>
          <span class="lut-dl-status">${esc(STATUS_LABEL[d.status] || d.status)}${d.endedAt ? ` · ${fmtTime(d.endedAt)}` : ''}</span>
        </div>
        <div class="lut-dl-bar"><div style="width:${pct}%" class="${d.status === 'done' ? 'is-done' : (d.status === 'error' ? 'is-error' : 'is-active')}"></div></div>
        <div class="lut-dl-meta">
          <span>${sizeText}</span>
          ${d.savedPath ? `<span title="${esc(d.savedPath)}">→ ${esc(d.savedPath)}</span>` : ''}
          ${d.error ? `<span class="is-error-text">${esc(d.error)}</span>` : ''}
        </div>
      </div>`;
    }).join('');
  }
}
customElements.define('lut-transfer-queue', LutTransferQueue);