// <lut-transfer-gallery> 传图 · 相机相册（只显示缩略图、懒加载、多选下载 JPG/RAW）
import { LutConfig } from '../config.js';
import {
  transferState, getTransferState, getDates, filteredTransferItems,
  requestThumb, getCachedThumb, toggleSelected, selectAllVisible, setTransferView,
  downloadItem, downloadSelected, connectCamera, disconnectCamera, isDownloading, fetchPreviewImage,
} from '../core/dlna.js';
import { logInfo, logWarn } from '../core/logger.js';
import { esc, fmtSize, toast } from './ui.js';

const FORMAT_LABEL = { jpg: 'JPG', raw: 'RAW', both: 'J+R' };

function normalizeKind(kind) {
  return kind === 'raw' || kind === 'jpg' ? kind : 'all';
}

function displayName(it, mode = 'all') {
  return mode === 'raw' ? (it.rawName || `${it.stem}.ARW`) : it.name;
}

function tagBadges(it, mode = 'all') {
  if (mode === 'jpg') return it.hasJpg ? '<span class="lut-tag jpg">JPG</span>' : '';
  if (mode === 'raw') return it.hasRaw ? '<span class="lut-tag raw">RAW</span>' : '';
  const parts = [];
  if (it.hasJpg) parts.push('<span class="lut-tag jpg">JPG</span>');
  if (it.hasRaw) parts.push('<span class="lut-tag raw">RAW</span>');
  return parts.join('');
}

function cardActionsHtml(it, mode = 'all') {
  const jpgBtn = `<button type="button" class="lut-dlbtn jpg" data-dl="jpg" ${it.hasJpg ? '' : 'disabled'}><span>↓</span> JPG</button>`;
  const rawTitle = it.rawDerived ? '这张相机条目没标注 RAW，下载时会按 ORG 通道尝试；若相机里没有 RAW 会提示失败' : '下载相机 ORG 原始 RAW 文件';
  const rawBtn = `<button type="button" class="lut-dlbtn raw" data-dl="raw" ${it.hasRaw ? '' : 'disabled'} title="${rawTitle}"><span>↓</span> RAW</button>`;
  if (mode === 'jpg') return jpgBtn;
  if (mode === 'raw') return rawBtn;
  return jpgBtn + rawBtn;
}

function canDirectThumb() {
  return typeof window !== 'undefined' && !!(window.__lutNativeCaps && window.__lutNativeCaps.directThumb);
}

function cardHtml(it, direct, mode = 'all') {
  const sel = transferState.selected.has(it.id);
  const cached = getCachedThumb(it);
  const ph = '<div class="lut-photo-ph" data-ph><span class="spinner"></span></div>';
  const d = direct || { ok: new Set(), failed: new Set() };
  const name = displayName(it, mode);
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
  const sizeHint = mode !== 'raw' && it.jpgSizeHint && it.hasJpg ? ` · JPG ${fmtSize(it.jpgSizeHint)}` : '';
  const sub = `${esc(it.date)}${sizeHint}`;
  return `<article class="lut-photo-card${sel ? ' sel' : ''}" data-id="${esc(it.id)}" data-format-mode="${mode}" data-has-raw="${it.hasRaw ? '1' : '0'}" data-has-jpg="${it.hasJpg ? '1' : '0'}">
    <div class="lut-photo-thumb" data-act="preview" role="button" tabindex="0" aria-label="放大预览 ${esc(name)}">
      ${img}
      <div class="lut-photo-badges">${tagBadges(it, mode)}</div>
    </div>
    <button type="button" class="lut-pick" data-act="toggle" aria-label="选择 ${esc(name)}" aria-pressed="${sel ? 'true' : 'false'}" title="选择（用于批量下载）">✓</button>
    <div class="lut-photo-meta">
      <div class="lut-photo-name" title="${esc(name)}">${esc(name)}</div>
      <div class="lut-photo-sub">${sub}</div>
    </div>
    <div class="lut-photo-actions">${cardActionsHtml(it, mode)}</div>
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
    this._gridSig = '';
    this._paintedKind = 'all';
    this._cardMap = new Map();

    this.innerHTML = `
      <section class="lut-panel lut-gallery">
        <div class="lut-panel-head">
          <div>
            <h2 class="lut-panel-title">相机相册</h2>
            <p class="lut-panel-desc">按日期、JPG/RAW 筛选并切换正序/倒序；选 JPG/RAW 只显示对应格式与下载按钮，全部显示 JPG+RAW；点缩略图放大预览，点右上角 ✓ 选择。</p>
          </div>
          <button type="button" class="lut-btn small" data-role="refresh">刷新相册</button>
        </div>
        <div class="lut-empty" data-role="empty">
          <p>还没有读取相机相册。</p>
          <button type="button" class="lut-btn primary" data-role="goConnect">去连接相机</button>
        </div>
        <div data-role="body" hidden>
          <div class="lut-gallery-toolbar">
            <div class="lut-gallery-datebar">
              <label class="lut-date-select">
                <span class="lut-date-label">日期</span>
                <select data-role="dateMenu" aria-label="按日期筛选"></select>
                <span class="lut-date-caret" aria-hidden="true">▾</span>
              </label>
              <div class="lut-seg lut-sort-seg" data-role="sortSeg" title="相册排序">
                <button type="button" data-sort="desc" title="最新日期、编号大的在前">倒序</button>
                <button type="button" data-sort="asc" title="最早日期、编号小的在前">正序</button>
              </div>
            </div>
            <div class="lut-gallery-row">
              <label class="lut-search">
                <span>⌕</span>
                <input type="search" data-role="search" placeholder="搜索文件名，如 DSC09837" autocomplete="off">
              </label>
              <div class="lut-seg-wrap" title="批量下载格式">
                <span class="lut-seg-label">下载</span>
                <div class="lut-seg" data-role="fmtSeg">
                  <button type="button" data-mode="jpg">JPG</button>
                  <button type="button" data-mode="raw">RAW</button>
                  <button type="button" data-mode="both" title="批量下载同拍的 JPG + RAW（J+R）">J+R</button>
                </div>
              </div>
            </div>
            <div class="lut-gallery-row lut-gallery-kindrow">
              <span class="lut-seg-label">筛选</span>
              <div class="lut-seg lut-kind-seg" data-role="kindSeg" role="group" aria-label="按文件格式筛选">
                <button type="button" data-kind="all" title="显示全部照片">全部</button>
                <button type="button" data-kind="jpg" title="只看机身带 JPG 的照片">JPG</button>
                <button type="button" data-kind="raw" title="只看机身带 RAW（ARW）的照片">RAW</button>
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
      <div class="lut-viewer" data-role="viewer" hidden role="dialog" aria-modal="true" aria-label="照片放大预览">
        <div class="lut-viewer-head">
          <div class="lut-viewer-info">
            <div class="lut-viewer-name" data-role="viewerTitle"></div>
            <div class="lut-viewer-sub" data-role="viewerSub"></div>
          </div>
          <button type="button" class="lut-viewer-pick" data-role="viewerPick" aria-pressed="false" title="选择当前照片（用于批量下载）">选择</button>
          <button type="button" class="lut-viewer-close" data-role="viewerClose" aria-label="关闭预览">✕</button>
        </div>
        <div class="lut-viewer-stage" data-role="viewerStage">
          <div class="lut-viewer-spin" data-role="viewerSpin"><span class="spinner"></span><span>加载大图预览…</span></div>
          <img class="lut-viewer-img" data-role="viewerImg" alt="" hidden>
          <div class="lut-viewer-msg" data-role="viewerMsg" hidden></div>
        </div>
        <div class="lut-viewer-foot">
          <span class="lut-viewer-tip" data-role="viewerTip">点击图片切换 2× 放大</span>
          <div class="lut-viewer-nav">
            <button type="button" data-role="viewerPrev" aria-label="上一张">‹</button>
            <span class="lut-viewer-pos" data-role="viewerPos"></span>
            <button type="button" data-role="viewerNext" aria-label="下一张">›</button>
          </div>
        </div>
      </div>
    `;

    this._els = {
      refresh: this.querySelector('[data-role="refresh"]'),
      empty: this.querySelector('[data-role="empty"]'),
      body: this.querySelector('[data-role="body"]'),
      dateMenu: this.querySelector('[data-role="dateMenu"]'),
      sortSeg: this.querySelector('[data-role="sortSeg"]'),
      search: this.querySelector('[data-role="search"]'),
      kindSeg: this.querySelector('[data-role="kindSeg"]'),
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
      viewer: this.querySelector('[data-role="viewer"]'),
      viewerTitle: this.querySelector('[data-role="viewerTitle"]'),
      viewerSub: this.querySelector('[data-role="viewerSub"]'),
      viewerPick: this.querySelector('[data-role="viewerPick"]'),
      viewerClose: this.querySelector('[data-role="viewerClose"]'),
      viewerStage: this.querySelector('[data-role="viewerStage"]'),
      viewerSpin: this.querySelector('[data-role="viewerSpin"]'),
      viewerImg: this.querySelector('[data-role="viewerImg"]'),
      viewerMsg: this.querySelector('[data-role="viewerMsg"]'),
      viewerTip: this.querySelector('[data-role="viewerTip"]'),
      viewerPrev: this.querySelector('[data-role="viewerPrev"]'),
      viewerNext: this.querySelector('[data-role="viewerNext"]'),
      viewerPos: this.querySelector('[data-role="viewerPos"]'),
    };
    this._viewerOpen = false;
    this._viewerIds = [];
    this._viewerId = '';
    this._viewerToken = 0;
    this._viewerMagnified = false;
    this._viewerPushed = false;
    this._viewerReturnFocus = null;
    this._dateSyncTimer = null;
    this._onViewerKey = (ev) => this._handleViewerKey(ev);
    this._onViewerNav = () => this._closeViewer({ fromHistory: true });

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
      const mode = btn.dataset.mode;
      const curKind = normalizeKind(getTransferState().view.kind);
      const patch = { format: mode };
      // 单格式视图下切换批量下载格式时，同步视图/退出单格式，避免“只看 RAW 却下载 JPG”
      if (curKind !== 'all') {
        if (mode === 'both') patch.kind = 'all';
        else if (mode === 'jpg' || mode === 'raw') patch.kind = mode;
      }
      setTransferView(patch);
      logInfo('transfer-gallery', 'format', mode);
    });
    this._els.kindSeg.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-kind]');
      if (!btn) return;
      const kind = normalizeKind(btn.dataset.kind);
      const curKind = normalizeKind(getTransferState().view.kind);
      if (kind === curKind) return;
      const patch = { kind, limit: LutConfig.transfer.pageSize || 120 };
      if (kind === 'jpg' || kind === 'raw') patch.format = kind;
      setTransferView(patch);
      logInfo('transfer-gallery', 'kind', kind);
    });
    this._els.dateMenu.addEventListener('change', () => {
      const date = this._els.dateMenu.value || 'all';
      setTransferView({ date, limit: LutConfig.transfer.pageSize || 120 });
      const total = filteredTransferItems().total;
      logInfo('transfer-gallery', 'date', `${date} · ${total}/${getTransferState().items.length}`);
    });
    this._els.sortSeg.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-sort]');
      if (!btn || btn.classList.contains('on')) return;
      const sort = btn.dataset.sort === 'asc' ? 'asc' : 'desc';
      setTransferView({ sort, limit: LutConfig.transfer.pageSize || 120 });
      logInfo('transfer-gallery', 'sort', sort);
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
        return;
      }
      if (ev.target.closest('[data-act="preview"]')) {
        this._openViewer(card.dataset.id);
      }
    });
    this._els.grid.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      if (ev.target.closest('[data-act="toggle"]')) return; // 原生 button 自己会触发 click，避免重复切换
      const thumb = ev.target.closest('.lut-photo-thumb[data-act="preview"]');
      if (!thumb) return;
      ev.preventDefault();
      const card = thumb.closest('.lut-photo-card');
      if (card) this._openViewer(card.dataset.id);
    });
    this._els.viewerPick.addEventListener('click', () => this._toggleViewerPick());
    this._els.viewerClose.addEventListener('click', () => this._closeViewer());
    this._els.viewerPrev.addEventListener('click', () => this._stepViewer(-1));
    this._els.viewerNext.addEventListener('click', () => this._stepViewer(1));
    this._els.viewerStage.addEventListener('click', (ev) => this._onViewerStageClick(ev));
    document.addEventListener('a7clut:navigation', this._onViewerNav);
    document.addEventListener('a7clut:subpage-shown', this._onViewerNav);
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
    if (this._onViewerNav) {
      document.removeEventListener('a7clut:navigation', this._onViewerNav);
      document.removeEventListener('a7clut:subpage-shown', this._onViewerNav);
    }
    document.removeEventListener('keydown', this._onViewerKey, true);
    if (this._viewerOpen) this._closeViewer();
    clearTimeout(this._searchTimer);
    clearTimeout(this._itemsTimer);
    clearTimeout(this._dateSyncTimer);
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

  _openViewer(id) {
    if (!this._els || this._viewerOpen || this._els.body.hidden) return;
    const { list } = filteredTransferItems();
    const ids = list.map((it) => it.id);
    if (!ids.includes(id)) return;
    this._viewerOpen = true;
    this._viewerIds = ids;
    this._viewerId = id;
    this._viewerMagnified = false;
    this._viewerToken += 1;
    this._viewerReturnFocus = document.activeElement;
    this._els.viewer.hidden = false;
    this._els.viewerStage.classList.remove('is-magnified');
    document.body.classList.add('lut-zoom-lock');
    document.addEventListener('keydown', this._onViewerKey, true);
    // 让 Android 返回键先关闭放大预览，而不是直接退回上一页
    try {
      history.pushState({ page: 'transfer', sub: 'transfer-gallery', galleryPreview: true }, '');
      this._viewerPushed = true;
    } catch (_) {
      this._viewerPushed = false;
    }
    this._showViewerItem(id);
    logInfo('transfer-gallery', 'preview.open', id);
    try { this._els.viewerClose.focus({ preventScroll: true }); } catch (_) {}
  }

  _showViewerItem(id) {
    if (!this._els || !this._viewerOpen) return;
    const item = transferState.items.find((x) => x.id === id);
    if (!item) {
      this._closeViewer();
      return;
    }
    this._viewerId = id;
    this._viewerMagnified = false;
    const idx = this._viewerIds.indexOf(id);
    const stage = this._els.viewerStage;
    stage.classList.remove('is-magnified');
    stage.scrollLeft = 0;
    stage.scrollTop = 0;
    const mode = normalizeKind(transferState.view.kind);
    this._els.viewerTitle.textContent = displayName(item, mode);
    const tags = [];
    if (mode === 'raw') {
      if (item.hasRaw) tags.push('RAW');
    } else if (mode === 'jpg') {
      if (item.hasJpg) tags.push('JPG');
    } else {
      if (item.hasJpg) tags.push('JPG');
      if (item.hasRaw) tags.push('RAW');
    }
    this._els.viewerSub.textContent = `${item.date}${tags.length ? ` · ${tags.join(' / ')}` : ''}`;
    this._els.viewerPos.textContent = `${idx + 1} / ${this._viewerIds.length}`;
    this._els.viewerPrev.disabled = idx <= 0;
    this._els.viewerNext.disabled = idx < 0 || idx >= this._viewerIds.length - 1;
    this._els.viewerTip.textContent = '点击图片切换 2× 放大';
    this._syncViewerPick();
    const img = this._els.viewerImg;
    img.hidden = true;
    img.classList.remove('is-loaded');
    img.removeAttribute('src');
    this._els.viewerMsg.hidden = true;
    this._els.viewerMsg.textContent = '';
    this._els.viewerSpin.hidden = false;

    const token = ++this._viewerToken;
    const src = item.previewUrl || item.thumbUrl || '';
    const cached = getCachedThumb(item);
    const card = this._cardMap.get(id);
    const cardImg = card && card.querySelector('.lut-photo-thumb img');
    const cardSrc = cardImg && cardImg.src ? cardImg.src : '';
    const fallback = cached || (/^data:/i.test(cardSrc) ? cardSrc : '');
    const still = () => token === this._viewerToken && this._viewerOpen;

    const showUrl = (url) => new Promise((resolve) => {
      if (!url || !still()) { resolve(false); return; }
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        img.onload = null;
        img.onerror = null;
        if (!still()) { resolve(false); return; }
        if (ok) {
          img.hidden = false;
          img.classList.add('is-loaded');
          this._els.viewerSpin.hidden = true;
          this._els.viewerMsg.hidden = true;
          resolve(true);
        } else {
          resolve(false);
        }
      };
      img.onload = () => finish(true);
      img.onerror = () => finish(false);
      img.src = url;
    });

    (async () => {
      // 真机优先让 WebView 直连机身 LRG/SM 预览资源；失败再经原生桥取回后再兜底到已缓存缩略图
      const canDirect = canDirectThumb() && /^https?:/i.test(src);
      if (canDirect && await showUrl(src)) return;
      if (!still()) return;
      const native = await fetchPreviewImage(item);
      if (!still()) return;
      if (native && native !== src && await showUrl(native)) return;
      if (fallback && fallback !== src && await showUrl(fallback)) return;
      if (!still()) return;
      if (src && !canDirect && await showUrl(src)) return;
      if (!still()) return;
      this._els.viewerSpin.hidden = true;
      this._els.viewerMsg.hidden = false;
      this._els.viewerMsg.textContent = '无法加载预览图，请确认仍连接相机热点后重试';
      logWarn('transfer-gallery', 'preview.fail', item.name);
    })();
  }

  _onViewerStageClick(ev) {
    if (!this._viewerOpen) return;
    if (ev.target === this._els.viewerImg) {
      if (!this._els.viewerImg.hidden) this._toggleViewerMagnify(ev);
      return;
    }
    if (ev.target === this._els.viewerStage) {
      if (this._viewerMagnified) this._toggleViewerMagnify(ev, true);
      else this._closeViewer();
    }
  }

  _toggleViewerMagnify(ev, center = false) {
    const stage = this._els.viewerStage;
    const img = this._els.viewerImg;
    if (!img || img.hidden) return;
    if (!this._viewerMagnified) {
      let rx = 0.5;
      let ry = 0.5;
      if (!center && ev && typeof ev.clientX === 'number') {
        const r = img.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          rx = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
          ry = Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height));
        }
      }
      this._viewerMagnified = true;
      stage.classList.add('is-magnified');
      this._els.viewerTip.textContent = '点击图片恢复适应屏幕';
      requestAnimationFrame(() => {
        if (!this._viewerMagnified) return;
        try {
          stage.scrollLeft = Math.max(0, rx * img.scrollWidth - stage.clientWidth / 2);
          stage.scrollTop = Math.max(0, ry * img.scrollHeight - stage.clientHeight / 2);
        } catch (_) {}
      });
      logInfo('transfer-gallery', 'preview.zoom', '2x');
    } else {
      this._viewerMagnified = false;
      stage.classList.remove('is-magnified');
      stage.scrollLeft = 0;
      stage.scrollTop = 0;
      this._els.viewerTip.textContent = '点击图片切换 2× 放大';
      logInfo('transfer-gallery', 'preview.zoom', 'fit');
    }
  }

  _syncViewerPick() {
    if (!this._els || !this._els.viewerPick) return;
    const sel = !!this._viewerId && getTransferState().selected.has(this._viewerId);
    const btn = this._els.viewerPick;
    btn.classList.toggle('is-selected', sel);
    btn.setAttribute('aria-pressed', sel ? 'true' : 'false');
    btn.textContent = sel ? '已选 ✓' : '选择';
    btn.title = sel ? '取消选择当前照片' : '选择当前照片（用于批量下载）';
  }

  _toggleViewerPick() {
    if (!this._viewerOpen || !this._viewerId) return;
    toggleSelected(this._viewerId);
    this._syncViewerPick();
    const item = transferState.items.find((x) => x.id === this._viewerId);
    logInfo('transfer-gallery', 'preview.select', `${this._viewerId} · ${getTransferState().selected.has(this._viewerId) ? 'selected' : 'unselected'}${item ? ` · ${item.name}` : ''}`);
  }

  _stepViewer(delta) {
    if (!this._viewerOpen) return;
    const idx = this._viewerIds.indexOf(this._viewerId);
    const next = idx + delta;
    if (idx < 0 || next < 0 || next >= this._viewerIds.length) return;
    this._showViewerItem(this._viewerIds[next]);
  }

  _handleViewerKey(ev) {
    if (!this._viewerOpen) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      this._closeViewer();
      return;
    }
    if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      ev.stopPropagation();
      this._stepViewer(-1);
      return;
    }
    if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      ev.stopPropagation();
      this._stepViewer(1);
    }
  }

  _closeViewer({ fromHistory = false } = {}) {
    if (!this._viewerOpen) return;
    this._viewerOpen = false;
    this._viewerToken += 1;
    this._viewerId = '';
    this._viewerMagnified = false;
    if (this._els && this._els.viewer) {
      this._els.viewer.hidden = true;
      this._els.viewerStage.classList.remove('is-magnified');
      this._els.viewerStage.scrollLeft = 0;
      this._els.viewerStage.scrollTop = 0;
      this._els.viewerImg.hidden = true;
      this._els.viewerImg.removeAttribute('src');
      this._els.viewerSpin.hidden = true;
      this._els.viewerMsg.hidden = true;
    }
    document.removeEventListener('keydown', this._onViewerKey, true);
    document.body.classList.remove('lut-zoom-lock');
    const pushed = this._viewerPushed;
    this._viewerPushed = false;
    if (pushed && !fromHistory) {
      try { history.back(); } catch (_) {}
    }
    const focusEl = this._viewerReturnFocus;
    this._viewerReturnFocus = null;
    try {
      if (focusEl && typeof focusEl.focus === 'function') focusEl.focus({ preventScroll: true });
    } catch (_) {}
    logInfo('transfer-gallery', 'preview.close', '');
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
    this._renderDateMenu();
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
    if (show) {
      const target = st.readingTarget || '';
      this._els.reading.textContent = target && target !== 'all'
        ? `正在读取 ${target} 的照片…`
        : `正在读取相册… 已显示 ${st.items.length} 张，可先浏览（缩略图会自动补齐）`;
    }
  }

  _onTransferEvent(reason) {
    if (!this._els) return;
    const st = getTransferState();
    if (reason === 'connected' || reason === 'disconnected' || reason === 'error' || reason === 'connecting') {
      if (this._viewerOpen && (reason === 'disconnected' || reason === 'error')) this._closeViewer();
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
    if (reason === 'dates') {
      if (!this._els.body.hidden) {
        this._renderDateMenu();
        this._syncToolbar();
      } else if (st.items.length) {
        this._renderAll();
      }
      return;
    }
    if (reason === 'view') {
      this._renderDateMenu();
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
    this._renderDateMenu();
    this._paintGrid();
    this._syncToolbar();
    this._syncProgress();
    this._renderReading();
  }

  _syncDateOptions(entries) {
    const el = this._els.dateMenu;
    const existing = new Map(Array.from(el.options).map((o) => [o.value, o]));
    const keep = new Set(entries.map((e) => e.value));
    for (const [value, opt] of existing) {
      if (!keep.has(value)) opt.remove();
    }
    entries.forEach((entry, idx) => {
      let opt = existing.get(entry.value);
      if (!opt) {
        opt = document.createElement('option');
        opt.value = entry.value;
      }
      if (opt.textContent !== entry.label) opt.textContent = entry.label;
      const at = el.options[idx] || null;
      if (at !== opt) el.insertBefore(opt, at);
    });
  }

  _renderDateMenu() {
    if (!this._els) return;
    const st = getTransferState();
    const sort = st.view.sort === 'asc' ? 'asc' : 'desc';
    const cur = st.view.date || 'all';
    // 日期目录从根 Browse 返回时就会进入 knownDates，边读边显示全部日期；照片读完后只更新数量
    const dates = getDates(st.items, sort, st.knownDates);
    const counts = new Map();
    for (const it of st.items) {
      if (it.date && it.date !== '未知日期') counts.set(it.date, (counts.get(it.date) || 0) + 1);
    }
    if (cur !== 'all' && !dates.includes(cur)) {
      if (st.connecting) return;
      setTransferView({ date: 'all', limit: LutConfig.transfer.pageSize || 120 });
      return;
    }
    const knownCounts = st.dateCounts || {};
    const doneSet = new Set(st.doneDates || []);
    const target = st.readingTarget || (st.connecting ? 'all' : '');
    const dateCount = (d) => {
      const loaded = counts.get(d) || 0;
      if (loaded > 0) return loaded;
      if (doneSet.has(d)) return 0;
      return Number(knownCounts[d]) || 0;
    };
    const allDone = dates.length > 0 && dates.every((d) => doneSet.has(d));
    const totalCount = (!dates.length || allDone)
      ? st.items.length
      : dates.reduce((sum, d) => sum + dateCount(d), 0);
    const entries = [{ value: 'all', label: `全部日期（${totalCount} 张）` }];
    for (const d of dates) {
      const cnt = counts.get(d) || 0;
      let countText;
      if (cnt > 0) countText = `${cnt} 张`;
      else if (doneSet.has(d)) countText = '0 张';
      else if (Number(knownCounts[d]) > 0) countText = `${Number(knownCounts[d])} 张`; // 根目录容器的 childCount：未读也直接显示张数
      else if (st.connecting && (target === 'all' || target === d)) countText = '读取中…';
      else countText = '未读';
      entries.push({ value: d, label: `${d}（${countText}）` });
    }
    this._syncDateOptions(entries);
    if (this._els.dateMenu.value !== cur) this._els.dateMenu.value = cur;
  }

  _syncCardFlags(card, it, mode = 'all') {
    if (!card || !it) return;
    const hr = it.hasRaw ? '1' : '0';
    const hj = it.hasJpg ? '1' : '0';
    if (card.dataset.hasRaw !== hr) card.dataset.hasRaw = hr;
    if (card.dataset.hasJpg !== hj) card.dataset.hasJpg = hj;
    if (card.dataset.formatMode !== mode) card.dataset.formatMode = mode;
    const name = displayName(it, mode);
    const badges = card.querySelector('.lut-photo-badges');
    const badgeHtml = tagBadges(it, mode);
    if (badges && badges.innerHTML !== badgeHtml) badges.innerHTML = badgeHtml;
    const nameEl = card.querySelector('.lut-photo-name');
    if (nameEl && nameEl.textContent !== name) {
      nameEl.textContent = name;
      nameEl.title = name;
    }
    const thumb = card.querySelector('.lut-photo-thumb');
    if (thumb) thumb.setAttribute('aria-label', `放大预览 ${name}`);
    const pick = card.querySelector('.lut-pick');
    if (pick) pick.setAttribute('aria-label', `选择 ${name}`);
    const sizeHint = mode !== 'raw' && it.jpgSizeHint && it.hasJpg ? ` · JPG ${fmtSize(it.jpgSizeHint)}` : '';
    const subText = `${it.date}${sizeHint}`;
    const subEl = card.querySelector('.lut-photo-sub');
    if (subEl && subEl.textContent !== subText) subEl.textContent = subText;
    for (const btn of card.querySelectorAll('[data-dl]')) {
      const fmt = btn.dataset.dl;
      btn.disabled = fmt === 'raw' ? !it.hasRaw : !it.hasJpg;
      if (fmt === 'raw') {
        const rawTitle = it.rawDerived ? '这张相机条目没标注 RAW，下载时会按 ORG 通道尝试；若相机里没有 RAW 会提示失败' : '下载相机 ORG 原始 RAW 文件';
        if (btn.title !== rawTitle) btn.title = rawTitle;
      }
    }
  }

  _clearGrid() {
    for (const card of Array.from(this._cardMap.values())) {
      if (this._io) this._io.unobserve(card);
    }
    this._cardMap.clear();
    this._gridSig = '';
    this._els.grid.innerHTML = '';
  }

  _paintGrid() {
    const st = getTransferState();
    const mode = normalizeKind(st.view.kind);
    const { list, total, limited } = filteredTransferItems();
    if (!list.length) {
      this._clearGrid();
      this._paintedKind = mode;
      this._els.grid.innerHTML = `<div class="lut-empty"><p>没有匹配的照片，换个日期、JPG/RAW 筛选或清空搜索词试试。</p></div>`;
      this._els.moreBox.hidden = true;
      return;
    }
    const sig = `${mode}|${list.map((it) => it.id).join('|')}`;
    if (sig !== this._gridSig) {
      if (mode !== this._paintedKind) {
        this._clearGrid();
        this._paintedKind = mode;
      }
      const direct = { ok: this._directOk, failed: this._directFailed };
      const keep = new Set(list.map((it) => it.id));
      // 删除已不在当前筛选/排序结果里的旧卡片
      for (const [id, card] of Array.from(this._cardMap.entries())) {
        if (keep.has(id)) continue;
        if (this._io) this._io.unobserve(card);
        card.remove();
        this._cardMap.delete(id);
      }
      const empty = this._els.grid.querySelector('.lut-empty');
      if (empty) empty.remove();
      const addedItems = [];
      const ordered = [];
      for (const it of list) {
        let card = this._cardMap.get(it.id);
        if (!card) {
          const wrap = document.createElement('div');
          wrap.innerHTML = cardHtml(it, direct, mode);
          card = wrap.firstElementChild;
          this._cardMap.set(it.id, card);
          addedItems.push(it);
        } else {
          this._syncCardFlags(card, it, mode);
        }
        ordered.push(card);
      }
      // 按目标顺序原地调整 DOM：已存在且顺序正确的卡片不移动，缩略图不重新加载
      let anchor = this._els.grid.firstElementChild;
      for (const card of ordered) {
        if (card === anchor) {
          anchor = anchor.nextElementSibling;
        } else {
          this._els.grid.insertBefore(card, anchor);
        }
      }
      this._gridSig = sig;
      if (this._io) {
        for (const card of ordered) {
          if (!this._observed.has(card)) {
            this._observed.add(card);
            this._io.observe(card);
          }
        }
      } else {
        // 无 IntersectionObserver 环境：直接请求新增卡片缩略图
        for (const it of addedItems) requestThumb(it);
      }
    } else {
      // 列表 id 未变时也要同步 RAW/JPG 标记（边读边合并 ARW 时会补充 hasRaw）
      for (const it of list) {
        const card = this._cardMap.get(it.id);
        if (card) this._syncCardFlags(card, it, mode);
      }
    }
    this._els.moreBox.hidden = !limited;
    this._els.more.textContent = `加载更多（已显示 ${list.length} / ${total}）`;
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
      const sel = st.selected.has(card.dataset.id);
      card.classList.toggle('sel', sel);
      const pick = card.querySelector('.lut-pick');
      if (pick) pick.setAttribute('aria-pressed', sel ? 'true' : 'false');
    }
    this._syncViewerPick();
    this._syncToolbar();
  }

  _syncToolbar() {
    const st = getTransferState();
    const { list, total } = filteredTransferItems();
    const modeLabel = FORMAT_LABEL[st.view.format || 'raw'] || 'RAW';
    const kind = normalizeKind(st.view.kind);
    const kindLabel = kind === 'raw' ? 'RAW' : (kind === 'jpg' ? 'JPG' : '');
    const selN = st.selected.size;
    const downloading = st.downloadActive || this._singleBusy;
    const narrowed = total !== st.items.length || list.length !== st.items.length || kind !== 'all';
    this._els.count.innerHTML = `共 <b>${st.items.length}</b> 张${narrowed ? `（当前${kindLabel ? ` ${kindLabel}` : ''} ${total} 张）` : ''}${selN ? ` · 已选 <b>${selN}</b> 张` : ''}`;
    const allSel = list.length && list.every((it) => st.selected.has(it.id));
    this._els.selAll.textContent = allSel ? '取消全选' : '全选';
    this._els.selAll.disabled = !list.length || downloading;
    const btn = this._els.dlSel;
    btn.disabled = selN === 0 || downloading;
    btn.textContent = selN ? (downloading ? '下载中…' : `下载所选（${modeLabel}）`) : '下载所选';
    // 格式筛选、批量下载格式与正倒序分段高亮
    for (const b of this._els.kindSeg.querySelectorAll('button[data-kind]')) {
      b.classList.toggle('on', b.dataset.kind === kind);
    }
    for (const b of this._els.fmtSeg.querySelectorAll('button[data-mode]')) {
      b.classList.toggle('on', b.dataset.mode === (st.view.format || 'raw'));
    }
    const sort = st.view.sort === 'asc' ? 'asc' : 'desc';
    for (const b of this._els.sortSeg.querySelectorAll('button[data-sort]')) {
      b.classList.toggle('on', b.dataset.sort === sort);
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