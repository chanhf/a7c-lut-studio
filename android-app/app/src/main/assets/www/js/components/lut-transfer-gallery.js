// <lut-transfer-gallery> 传图 · 相机相册（只显示缩略图、懒加载、多选下载 JPG/RAW）
import { LutConfig } from '../config.js';
import {
  transferState, getTransferState, getDates, filteredTransferItems,
  requestThumb, getCachedThumb, toggleSelected, selectAllVisible, setTransferView,
  downloadItem, downloadSelected, connectCamera, disconnectCamera, isDownloading,
} from '../core/dlna.js';
import { logInfo, logWarn } from '../core/logger.js';
import { esc, fmtSize, toast } from './ui.js';

const FORMAT_LABEL = { jpg: 'JPG', raw: 'RAW', both: 'J+R' };

function tagBadges(it) {
  const parts = [];
  if (it.hasJpg) parts.push('<span class="lut-tag jpg">JPG</span>');
  if (it.hasRaw) parts.push('<span class="lut-tag raw">RAW</span>');
  return parts.join('');
}

function canDirectThumb() {
  return typeof window !== 'undefined' && !!(window.__lutNativeCaps && window.__lutNativeCaps.directThumb);
}

function cardHtml(it, direct) {
  const sel = transferState.selected.has(it.id);
  const cached = getCachedThumb(it);
  const ph = '<div class="lut-photo-ph" data-ph><span class="spinner"></span></div>';
  const d = direct || { ok: new Set(), failed: new Set() };
  let img;
  if (cached) {
    img = `<img src="${cached}" alt="" class="is-loaded">`;
  } else if (d.ok.has(it.id) && it.thumbUrl) {
    img = `<img src="${esc(it.thumbUrl)}" alt="" class="is-loaded">`;
  } else if (canDirectThumb() && it.thumbUrl && !d.failed.has(it.id)) {
    // 真机：让 WebView 直接按 URL 拉缩略图（原生并行连接+缓存，不走 base64 桥）；失败由 error 事件回退到原生桥
    img = `${ph}<img src="${esc(it.thumbUrl)}" alt="" class="is-direct" data-direct="1" loading="lazy" decoding="async">`;
  } else {
    img = ph;
  }
  const sub = `${esc(it.date)}${it.jpgSizeHint && it.hasJpg ? ` · JPG ${fmtSize(it.jpgSizeHint)}` : ''}`;
  return `<article class="lut-photo-card${sel ? ' sel' : ''}" data-id="${esc(it.id)}" data-has-raw="${it.hasRaw ? '1' : '0'}" data-has-jpg="${it.hasJpg ? '1' : '0'}">
    <div class="lut-photo-thumb" data-act="toggle" role="button" tabindex="0" aria-label="选择 ${esc(it.name)}">
      ${img}
      <div class="lut-photo-badges">${tagBadges(it)}</div>
      <span class="lut-pick" aria-hidden="true">✓</span>
    </div>
    <div class="lut-photo-meta">
      <div class="lut-photo-name" title="${esc(it.name)}">${esc(it.name)}</div>
      <div class="lut-photo-sub">${sub}</div>
    </div>
    <div class="lut-photo-actions">
      <button type="button" class="lut-dlbtn jpg" data-dl="jpg" ${it.hasJpg ? '' : 'disabled'}><span>↓</span> JPG</button>
      <button type="button" class="lut-dlbtn raw" data-dl="raw" ${it.hasRaw ? '' : 'disabled'} title="${it.rawDerived ? '这张相机条目没标注 RAW，下载时会按 ORG 通道尝试；若相机里没有 RAW 会提示失败' : '下载相机 ORG 原始 RAW 文件'}"><span>↓</span> RAW</button>
    </div>
    <div class="lut-photo-prog"><div data-prog="1"></div></div>
  </article>`;
}

export class LutTransferGallery extends HTMLElement {
  connectedCallback() {
    if (this._inited) return;
    this._inited = true;
    this._singleBusy = false;
    this._searchTimer = null;
    this._io = null;
    this._observed = new WeakSet();
    this._directOk = new Set();
    this._directFailed = new Set();
    this._itemsTimer = null;

    this.innerHTML = `
      <section class="lut-panel lut-gallery">
        <div class="lut-panel-head">
          <div>
            <h2 class="lut-panel-title">相机相册</h2>
            <p class="lut-panel-desc">只显示缩略图，默认最新日期在前；点缩略图选择，单选或批量下载 JPG / RAW。</p>
          </div>
          <button type="button" class="lut-btn small" data-role="refresh">刷新相册</button>
        </div>
        <div class="lut-empty" data-role="empty">
          <p>还没有读取相机相册。</p>
          <button type="button" class="lut-btn primary" data-role="goConnect">去连接相机</button>
        </div>
        <div data-role="body" hidden>
          <div class="lut-gallery-toolbar">
            <div class="lut-date-chips" data-role="dates"></div>
            <div class="lut-gallery-row">
              <label class="lut-search">
                <span>⌕</span>
                <input type="search" data-role="search" placeholder="搜索文件名，如 DSC09837" autocomplete="off">
              </label>
              <div class="lut-seg" data-role="fmtSeg" title="批量下载格式">
                <button type="button" data-mode="jpg">JPG</button>
                <button type="button" data-mode="raw">RAW</button>
                <button type="button" data-mode="both" title="批量下载同拍的 JPG + RAW（J+R）">J+R</button>
              </div>
            </div>
            <div class="lut-gallery-row lut-gallery-bulk">
              <span class="lut-gallery-count" data-role="count"></span>
              <button type="button" class="lut-btn small" data-role="selAll">全选</button>
              <button type="button" class="lut-btn primary small" data-role="dlSel" disabled>下载所选</button>
            </div>
            <div class="lut-batch-status" data-role="batch" hidden></div>
            <div class="lut-batch-status lut-reading" data-role="reading" hidden></div>
          </div>
          <div class="lut-photo-grid" data-role="grid"></div>
          <div class="lut-gallery-more" data-role="moreBox" hidden>
            <button type="button" class="lut-btn" data-role="more">加载更多</button>
          </div>
        </div>
      </section>
    `;

    this._els = {
      refresh: this.querySelector('[data-role="refresh"]'),
      empty: this.querySelector('[data-role="empty"]'),
      body: this.querySelector('[data-role="body"]'),
      dates: this.querySelector('[data-role="dates"]'),
      search: this.querySelector('[data-role="search"]'),
      fmtSeg: this.querySelector('[data-role="fmtSeg"]'),
      count: this.querySelector('[data-role="count"]'),
      selAll: this.querySelector('[data-role="selAll"]'),
      dlSel: this.querySelector('[data-role="dlSel"]'),
      batch: this.querySelector('[data-role="batch"]'),
      reading: this.querySelector('[data-role="reading"]'),
      grid: this.querySelector('[data-role="grid"]'),
      moreBox: this.querySelector('[data-role="moreBox"]'),
      more: this.querySelector('[data-role="more"]'),
      goConnect: this.querySelector('[data-role="goConnect"]'),
    };

    this._els.refresh.addEventListener('click', () => this._refresh());
    this._els.goConnect.addEventListener('click', () => this._goConnect());
    this._els.selAll.addEventListener('click', () => {
      selectAllVisible();
    });
    this._els.dlSel.addEventListener('click', () => this._batchDownload());
    this._els.more.addEventListener('click', () => {
      transferState.view.limit += LutConfig.transfer.pageSize || 120;
      this._paintGrid();
    });
    this._els.search.addEventListener('input', () => {
      clearTimeout(this._searchTimer);
      this._searchTimer = setTimeout(() => {
        setTransferView({ query: this._els.search.value || '', limit: LutConfig.transfer.pageSize || 120 });
      }, 160);
    });
    this._els.fmtSeg.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-mode]');
      if (!btn) return;
      setTransferView({ format: btn.dataset.mode });
      logInfo('transfer-gallery', 'format', btn.dataset.mode);
    });
    this._els.dates.addEventListener('click', (ev) => {
      const chip = ev.target.closest('button[data-date]');
      if (!chip) return;
      setTransferView({ date: chip.dataset.date, limit: LutConfig.transfer.pageSize || 120 });
      logInfo('transfer-gallery', 'date', chip.dataset.date);
    });
    this._els.grid.addEventListener('click', (ev) => {
      const card = ev.target.closest('.lut-photo-card');
      if (!card) return;
      const dlBtn = ev.target.closest('[data-dl]');
      if (dlBtn) {
        if (dlBtn.disabled) return;
        ev.stopPropagation();
        this._downloadSingle(card.dataset.id, dlBtn.dataset.dl);
        return;
      }
      if (ev.target.closest('[data-act="toggle"]')) {
        toggleSelected(card.dataset.id);
      }
    });
    this._els.grid.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const card = ev.target.closest('.lut-photo-card');
      if (!card || !ev.target.closest('[data-act="toggle"]')) return;
      ev.preventDefault();
      toggleSelected(card.dataset.id);
    });
    // 真机直连缩略图的 load / error 捕获（load 不冒泡，用捕获阶段）
    this._els.grid.addEventListener('load', (ev) => this._onGridImgLoad(ev), true);
    this._els.grid.addEventListener('error', (ev) => this._onGridImgError(ev), true);

    this._onTransfer = (ev) => this._onTransferEvent(ev && ev.detail ? ev.detail.reason : '');
    document.addEventListener('a7clut:transfer', this._onTransfer);

    this._setupObserver();
    logInfo('transfer-gallery', 'mounted', '');
    this._renderAll();
  }

  disconnectedCallback() {
    if (this._onTransfer) document.removeEventListener('a7clut:transfer', this._onTransfer);
    clearTimeout(this._searchTimer);
    clearTimeout(this._itemsTimer);
    if (this._io) this._io.disconnect();
  }

  _onGridImgLoad(ev) {
    const img = ev.target;
    if (!img || img.tagName !== 'IMG' || !img.dataset || img.dataset.direct !== '1') return;
    const card = img.closest('.lut-photo-card');
    if (!card) return;
    img.classList.add('is-loaded');
    const ph = img.parentElement && img.parentElement.querySelector('[data-ph]');
    if (ph) ph.remove();
    this._directOk.add(card.dataset.id);
  }

  _onGridImgError(ev) {
    const img = ev.target;
    if (!img || img.tagName !== 'IMG' || !img.dataset || img.dataset.direct !== '1') return;
    const card = img.closest('.lut-photo-card');
    if (!card) return;
    const id = card.dataset.id;
    const holder = img.parentElement;
    this._directFailed.add(id);
    img.remove();
    const item = transferState.items.find((x) => x.id === id);
    let ph = holder && holder.querySelector('[data-ph]');
    if (!ph && holder) {
      ph = document.createElement('div');
      ph.className = 'lut-photo-ph';
      ph.setAttribute('data-ph', '');
      ph.innerHTML = '<span class="spinner"></span>';
      holder.prepend(ph);
    }
    logWarn('transfer-gallery', 'direct thumb failed → bridge', item ? item.name : id);
    if (item) requestThumb(item);
  }

  _setupObserver() {
    if (typeof IntersectionObserver === 'undefined') return;
    this._io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const card = entry.target;
        if (this._io) this._io.unobserve(card);
        const id = card.dataset.id;
        const item = transferState.items.find((x) => x.id === id);
        if (!item) continue;
        if (getCachedThumb(item)) { this._applyThumb(card, getCachedThumb(item)); continue; }
        // 真机直连模式：可见的缩略图交给 WebView 自己的 <img> 加载；只有已失败的才回退原生桥
        if (canDirectThumb() && item.thumbUrl && !this._directFailed.has(id)) continue;
        requestThumb(item);
      }
    }, { rootMargin: '600px 0px' });
  }

  _goConnect() {
    this.dispatchEvent(new CustomEvent('a7clut:navigate', { bubbles: true, detail: { tab: 'transfer', sub: 'transfer-connect' } }));
  }

  async _refresh() {
    if (this._singleBusy || isDownloading()) {
      toast('有下载任务进行中，先等下载完成', 'info');
      return;
    }
    const btn = this._els.refresh;
    btn.disabled = true;
    btn.textContent = '正在刷新…';
    const ok = await connectCamera();
    btn.disabled = false;
    btn.textContent = '刷新相册';
    if (ok) toast(`已刷新：${getTransferState().items.length} 张照片`, 'ok');
    else toast(getTransferState().lastError || '读取失败', 'error', 3500);
  }

  _scheduleItemsRender() {
    if (this._itemsTimer) return;
    this._itemsTimer = setTimeout(() => {
      this._itemsTimer = null;
      this._applyItemsProgress();
    }, 60);
  }

  _applyItemsProgress() {
    if (!this._els) return;
    const st = getTransferState();
    if (!st.items.length) return;
    if (this._els.body.hidden) {
      this._renderAll();
      return;
    }
    this._renderChips();
    this._paintGrid();
    this._syncToolbar();
    this._renderReading();
  }

  _renderReading() {
    if (!this._els || !this._els.reading) return;
    const st = getTransferState();
    const reading = !!st.connecting;
    this._els.refresh.disabled = reading;
    this._els.refresh.textContent = reading ? '正在读取…' : '刷新相册';
    const show = reading && st.items.length > 0;
    this._els.reading.hidden = !show;
    if (show) this._els.reading.textContent = `正在读取相册… 已显示 ${st.items.length} 张，可先浏览（缩略图会自动补齐）`;
  }

  _onTransferEvent(reason) {
    if (!this._els) return;
    const st = getTransferState();
    if (reason === 'connected' || reason === 'disconnected' || reason === 'error' || reason === 'connecting') {
      this._renderAll();
      return;
    }
    if (reason === 'items') {
      this._scheduleItemsRender();
      return;
    }
    if (reason === 'progress') {
      if (st.items.length && !this._els.body.hidden) this._renderReading();
      else if (st.connecting && this._els.body.hidden) this._renderAll();
      return;
    }
    if (reason === 'view') {
      this._renderChips();
      this._paintGrid();
      this._syncToolbar();
      return;
    }
    if (reason === 'selection') {
      this._syncSelection();
      return;
    }
    if (reason === 'thumb') {
      this._applyAllCachedThumbs();
      return;
    }
    if (reason === 'download' || reason === 'batch-start' || reason === 'batch-progress' || reason === 'batch-done') {
      this._syncProgress();
      this._syncToolbar();
      return;
    }
  }

  _renderAll() {
    if (!this._els) return;
    const st = getTransferState();
    // 边读边显示：连接过程中一旦读到第一批照片就进入相册界面
    const connected = st.items.length > 0 && (st.connected || st.connecting);
    this._els.empty.hidden = connected;
    this._els.body.hidden = !connected;
    this._els.empty.querySelector('p').textContent = st.connecting
      ? (st.busyText || '正在连接相机…')
      : (st.lastError ? `上次读取失败：${st.lastError}` : '还没有读取相机相册。');
    this._els.goConnect.textContent = st.connecting ? '正在连接…' : (st.lastError ? '重试连接' : '去连接相机');
    this._els.goConnect.disabled = !!st.connecting;
    this._els.refresh.disabled = !!st.connecting;
    this._els.refresh.textContent = st.connecting ? '正在读取…' : '刷新相册';
    if (!connected) return;
    if (document.activeElement !== this._els.search) this._els.search.value = st.view.query || '';
    this._renderChips();
    this._paintGrid();
    this._syncToolbar();
    this._syncProgress();
    this._renderReading();
  }

  _renderChips() {
    const st = getTransferState();
    const dates = getDates(st.items);
    const cur = st.view.date || 'all';
    const chips = [`<button type="button" class="lut-chip${cur === 'all' ? ' on' : ''}" data-date="all">全部 ${st.items.length}</button>`];
    for (const d of dates) {
      const n = st.items.filter((it) => it.date === d).length;
      chips.push(`<button type="button" class="lut-chip${cur === d ? ' on' : ''}" data-date="${esc(d)}">${esc(d)} (${n})</button>`);
    }
    this._els.dates.innerHTML = chips.join('');
  }

  _paintGrid() {
    const st = getTransferState();
    const { list, total, limited } = filteredTransferItems();
    if (!list.length) {
      this._els.grid.innerHTML = `<div class="lut-empty"><p>没有匹配的照片，换个日期或清空搜索词试试。</p></div>`;
      this._els.moreBox.hidden = true;
      return;
    }
    const direct = { ok: this._directOk, failed: this._directFailed };
    this._els.grid.innerHTML = list.map((it) => cardHtml(it, direct)).join('');
    this._els.moreBox.hidden = !limited;
    this._els.more.textContent = `加载更多（已显示 ${list.length} / ${total}）`;
    // 缩略图懒加载
    if (this._io) {
      for (const card of this._els.grid.querySelectorAll('.lut-photo-card')) {
        if (!this._observed.has(card)) {
          this._observed.add(card);
          this._io.observe(card);
        }
      }
    } else {
      // 无 IntersectionObserver 环境：直接请求
      for (const it of list) requestThumb(it);
    }
    this._syncProgress();
  }

  _applyThumb(card, dataUrl) {
    if (!card || !dataUrl) return;
    const holder = card.querySelector('.lut-photo-thumb');
    if (!holder) return;
    let img = holder.querySelector('img');
    if (!img) {
      const ph = holder.querySelector('[data-ph]');
      img = document.createElement('img');
      img.alt = '';
      img.className = 'is-loaded';
      if (ph) ph.replaceWith(img); else holder.prepend(img);
    }
    if (img.src !== dataUrl) img.src = dataUrl;
  }

  _applyAllCachedThumbs() {
    if (!this._els || this._els.body.hidden) return;
    for (const card of this._els.grid.querySelectorAll('.lut-photo-card')) {
      const cached = getCachedThumb({ id: card.dataset.id });
      if (cached) this._applyThumb(card, cached);
    }
  }

  _syncSelection() {
    const st = getTransferState();
    for (const card of this._els.grid.querySelectorAll('.lut-photo-card')) {
      card.classList.toggle('sel', st.selected.has(card.dataset.id));
    }
    this._syncToolbar();
  }

  _syncToolbar() {
    const st = getTransferState();
    const { list, total } = filteredTransferItems();
    const modeLabel = FORMAT_LABEL[st.view.format || 'raw'] || 'RAW';
    const selN = st.selected.size;
    const downloading = st.downloadActive || this._singleBusy;
    this._els.count.innerHTML = `共 <b>${st.items.length}</b> 张${list.length !== st.items.length ? `（当前 ${total}）` : ''}${selN ? ` · 已选 <b>${selN}</b> 张` : ''}`;
    const allSel = list.length && list.every((it) => st.selected.has(it.id));
    this._els.selAll.textContent = allSel ? '取消全选' : '全选';
    this._els.selAll.disabled = !list.length || downloading;
    const btn = this._els.dlSel;
    btn.disabled = selN === 0 || downloading;
    btn.textContent = selN ? (downloading ? '下载中…' : `下载所选（${modeLabel}）`) : '下载所选';
    // 格式分段高亮
    for (const b of this._els.fmtSeg.querySelectorAll('button[data-mode]')) {
      b.classList.toggle('on', b.dataset.mode === (st.view.format || 'raw'));
    }
    // 批量状态
    const active = st.downloads.filter((d) => d.status === 'pending' || d.status === 'downloading');
    const done = st.downloads.filter((d) => d.status === 'done').length;
    const errs = st.downloads.filter((d) => d.status === 'error').length;
    if (st.downloadActive) {
      const cur = active[0];
      const detail = cur ? `${cur.fileName}${cur.total ? ` ${fmtSize(cur.got)} / ${fmtSize(cur.total)}` : (cur.got ? ` ${fmtSize(cur.got)}` : '')}` : '准备中…';
      this._els.batch.hidden = false;
      this._els.batch.textContent = `正在下载：${detail} · 已完成 ${done}${errs ? ` · 失败 ${errs}` : ''}`;
    } else if (st.downloads.length) {
      this._els.batch.hidden = false;
      this._els.batch.textContent = `本轮下载完成：成功 ${done}${errs ? ` · 失败 ${errs}` : ''}`;
    } else {
      this._els.batch.hidden = true;
    }
  }

  _syncProgress() {
    const st = getTransferState();
    if (!this._els || this._els.body.hidden) return;
    for (const card of this._els.grid.querySelectorAll('.lut-photo-card')) {
      const id = card.dataset.id;
      const bar = card.querySelector('[data-prog]');
      const btnJpg = card.querySelector('[data-dl="jpg"]');
      const btnRaw = card.querySelector('[data-dl="raw"]');
      // 找到该卡片最近一条下载（优先进行中）
      const entries = st.downloads.filter((d) => d.itemId === id);
      const active = entries.find((d) => d.status === 'downloading' || d.status === 'pending');
      const latest = active || entries[0];
      const busy = !!active;
      const anyBusy = busy || st.downloadActive || this._singleBusy;
      card.classList.toggle('is-dling', busy);
      if (btnJpg) btnJpg.disabled = card.dataset.hasJpg !== '1' || anyBusy;
      if (btnRaw) btnRaw.disabled = card.dataset.hasRaw !== '1' || anyBusy;
      if (!bar) continue;
      if (busy) {
        const pct = latest.total > 0 ? Math.min(100, Math.round(latest.got / latest.total * 100)) : (latest.got > 0 ? 12 : 4);
        bar.style.width = `${pct}%`;
        bar.className = 'is-active';
      } else if (latest && latest.status === 'done') {
        bar.style.width = '100%';
        bar.className = 'is-done';
      } else if (latest && latest.status === 'error') {
        bar.style.width = '100%';
        bar.className = 'is-error';
      } else {
        bar.style.width = '0%';
        bar.className = '';
      }
    }
  }

  async _downloadSingle(itemId, fmt) {
    if (this._singleBusy || getTransferState().downloadActive) {
      toast('当前有下载任务进行中', 'info');
      return;
    }
    const item = getTransferState().items.find((x) => x.id === itemId);
    if (!item) return;
    this._singleBusy = true;
    this._syncToolbar();
    this._syncProgress();
    toast(`开始下载 ${item.stem}.${fmt === 'raw' ? 'ARW' : 'JPG'}`, 'info', 1800);
    const r = await downloadItem(item, fmt);
    this._singleBusy = false;
    this._syncToolbar();
    this._syncProgress();
    if (r.ok) {
      toast(`已保存 ${r.fileName}（${fmtSize(r.bytes)}）→ ${r.path || '浏览器下载'}`, 'ok', 3200);
    } else {
      toast(`下载失败：${r.error || '未知错误'}`, 'error', 3600);
    }
  }

  async _batchDownload() {
    if (isDownloading()) {
      toast('当前有下载任务进行中', 'info');
      return;
    }
    const st = getTransferState();
    if (!st.selected.size) {
      toast('请先选择照片', 'info');
      return;
    }
    logInfo('transfer-gallery', 'batch.click', `selected=${st.selected.size} mode=${st.view.format}`);
    const p = downloadSelected();
    this._syncToolbar();
    const r = await p;
    this._syncToolbar();
    this._syncProgress();
    if (!r) return;
    if (r.error) {
      toast(r.error, 'error');
    } else if (r.ok) {
      toast(`批量下载完成：成功 ${r.okCount} 个${r.skipped ? `，跳过 ${r.skipped} 个` : ''}`, 'ok', 3500);
    } else {
      toast(`批量下载结束：成功 ${r.okCount} 个，失败 ${r.failCount} 个${r.skipped ? `，跳过 ${r.skipped} 个` : ''}`, 'error', 4200);
    }
  }
}
customElements.define('lut-transfer-gallery', LutTransferGallery);