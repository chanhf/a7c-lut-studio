// <lut-preview> 滤镜预览：内置 ARW 预解码 camera-linear 预览图 + 强度条 + 原图对比 + 更换预览图
import { LutConfig } from '../config.js';
import { store } from '../core/store.js';
import { renderLookPixels, renderLinearPixels, renderLinearAsStock } from '../core/renderer.js';
import { WebGLLinearRenderer } from '../core/renderer_gl.js';
import {
  fetchBuiltinLinear, fetchMonitorBuffer, getCustomMonitor, saveCustomMonitor, clearCustomMonitor,
  loadImageFromSrc, preprocessMonitorImage,
} from '../core/monitor.js';
import { pickImage } from '../core/bridge.js';
import { getPackBytes, getPackStem } from '../core/packs.js';
import { uploadPackToCamera, cameraErrorText } from '../core/camera_api.js';
import { logInfo, logWarn, logError, logDebug } from '../core/logger.js';
import { esc, toast, errText } from './ui.js';

export class LutPreview extends HTMLElement {
  connectedCallback() {
    if (this._inited) return;
    this._inited = true;

    this._els = {};
    this._renderTimer = null;
    this._renderSeq = 0;
    this._hasDrawn = false;
    this._lastKey = '';
    this._lastRgba = null;
    this._mode = '';
    this._width = 0;
    this._height = 0;
    this._linear = null;
    this._srcRgba = null;
    this._stockRgba = null;
    this._sourceLabel = '';
    this._custom = null;
    this._replacing = false;
    this._gl = null;
    this._ctx2d = null;
    this._sending = false;
    this._sendConfirmData = null;
    this._zoomOpen = false;
    this._zoomMagnified = false;
    this._zoomCompareAt = 0;
    this._zoomControlAt = 0;
    this._suppressStageClickUntil = 0;
    this._debounceStart = 0;
    this._forceNextRender = false;
    this._glLost = false;
    this._strengthLogPending = false;

    this.innerHTML = `
      <section class="lut-card lut-preview-card">
        <header class="lut-card-head">
          <div>
            <h2 class="lut-card-title">滤镜预览</h2>
            <p class="lut-card-sub" data-role="meta">准备中…</p>
          </div>
          <div class="lut-head-actions">
            <button type="button" class="lut-btn primary small" data-role="sendToCamera">传输到相机</button>
            <button type="button" class="lut-btn ghost small" data-role="compare" aria-pressed="false">原图对比</button>
          </div>
        </header>

        <div class="lut-notice" data-role="sendNotice" hidden></div>
        <div class="lut-inline-confirm" data-role="sendConfirm" hidden>
          <span data-role="sendConfirmText"></span>
          <div class="actions">
            <button type="button" class="lut-btn danger small" data-role="sendConfirmYes">覆盖上传</button>
            <button type="button" class="lut-btn small" data-role="sendConfirmNo">取消</button>
          </div>
        </div>

        <div class="lut-stage" data-role="stage">
          <canvas data-role="canvas" width="480" height="321"></canvas>
          <span class="lut-stage-tag" data-role="stageTag" hidden></span>
          <span class="lut-zoom-hint" data-role="zoomHint" hidden>点击图片放大</span>
          <button type="button" class="lut-zoom-close" data-role="zoomClose" aria-label="退出放大">✕</button>
          <button type="button" class="lut-zoom-compare" data-role="zoomCompare" aria-pressed="false" aria-label="对比原图" title="对比原图">原图</button>
          <button type="button" class="lut-zoom-close-btn" data-role="zoomCloseBtn" aria-label="关闭预览">关闭预览</button>
          <span class="lut-zoom-tip" data-role="zoomTip">点击图片切换 2× 放大</span>
          <div class="lut-stage-msg" data-role="msg">加载预览图…</div>
        </div>

        <div class="lut-preview-bar">
          <label class="lut-field">
            <span>滤镜包</span>
            <select class="lut-select" data-role="pack"></select>
          </label>
          <label class="lut-field grow">
            <span>Look</span>
            <select class="lut-select" data-role="look"></select>
          </label>
        </div>

        <label class="lut-slider-row">
          <span class="lut-slider-label">强度</span>
          <input class="lut-range" type="range" data-role="strength" min="0" max="100" step="1" value="100">
          <output class="lut-slider-out" data-role="strengthOut">100%</output>
        </label>

        <div class="lut-row lut-row-between lut-row-wrap">
          <p class="lut-source" data-role="source"></p>
          <div class="lut-row lut-row-wrap">
            <button type="button" class="lut-btn small" data-role="resetStrength">强度 100%</button>
            <button type="button" class="lut-btn small" data-role="replaceMonitor">更换预览图</button>
            <button type="button" class="lut-btn small ghost" data-role="resetMonitor" hidden>恢复默认</button>
          </div>
        </div>
      </section>
    `;

    this._els = {
      meta: this.querySelector('[data-role="meta"]'),
      compare: this.querySelector('[data-role="compare"]'),
      sendToCamera: this.querySelector('[data-role="sendToCamera"]'),
      sendNotice: this.querySelector('[data-role="sendNotice"]'),
      sendConfirm: this.querySelector('[data-role="sendConfirm"]'),
      sendConfirmText: this.querySelector('[data-role="sendConfirmText"]'),
      sendConfirmYes: this.querySelector('[data-role="sendConfirmYes"]'),
      sendConfirmNo: this.querySelector('[data-role="sendConfirmNo"]'),
      stage: this.querySelector('[data-role="stage"]'),
      canvas: this.querySelector('[data-role="canvas"]'),
      stageTag: this.querySelector('[data-role="stageTag"]'),
      zoomHint: this.querySelector('[data-role="zoomHint"]'),
      zoomClose: this.querySelector('[data-role="zoomClose"]'),
      zoomCloseBtn: this.querySelector('[data-role="zoomCloseBtn"]'),
      zoomCompare: this.querySelector('[data-role="zoomCompare"]'),
      zoomTip: this.querySelector('[data-role="zoomTip"]'),
      msg: this.querySelector('[data-role="msg"]'),
      pack: this.querySelector('[data-role="pack"]'),
      look: this.querySelector('[data-role="look"]'),
      strength: this.querySelector('[data-role="strength"]'),
      strengthOut: this.querySelector('[data-role="strengthOut"]'),
      source: this.querySelector('[data-role="source"]'),
      resetStrength: this.querySelector('[data-role="resetStrength"]'),
      replaceMonitor: this.querySelector('[data-role="replaceMonitor"]'),
      resetMonitor: this.querySelector('[data-role="resetMonitor"]'),
    };

    this._els.pack.addEventListener('change', () => {
      logInfo('preview', '切换滤镜包', this._els.pack.value);
      store.selectPack(this._els.pack.value);
    });
    this._els.look.addEventListener('change', () => {
      const packId = store.selectedPackId;
      logInfo('preview', '选择 Look', `pack=${packId || '-'} · slot=${this._els.look.value}`);
      if (packId) store.selectLook(packId, Number(this._els.look.value) || 1);
    });
    this._els.strength.addEventListener('input', () => {
      this._onStrengthFromSlider(false);
    });
    this._els.strength.addEventListener('change', () => {
      this._onStrengthFromSlider(true);
    });
    this._els.resetStrength.addEventListener('click', () => {
      logInfo('preview', '强度恢复 100%');
      this._forceNextRender = true;
      store.update({ strength: 1, compare: false });
    });
    this._els.compare.addEventListener('click', () => {
      logInfo('preview', '切换原图对比', store.compare ? '关闭对比' : '开启对比');
      store.update({ compare: !store.compare });
    });
    this._els.sendToCamera.addEventListener('click', () => {
      logInfo('preview', '点击传输到相机');
      this._sendPack(false);
    });
    this._els.sendConfirmYes.addEventListener('click', () => {
      const c = this._sendConfirmData;
      this._sendConfirmData = null;
      this._paintSendConfirm();
      if (c) this._sendPack(true);
    });
    this._els.sendConfirmNo.addEventListener('click', () => {
      this._sendConfirmData = null;
      this._paintSendConfirm();
      this._paintSendNotice('info', '已取消覆盖上传');
    });
    this._els.replaceMonitor.addEventListener('click', () => {
      logInfo('preview', '点击更换预览图');
      this._replaceMonitor();
    });
    this._els.resetMonitor.addEventListener('click', () => {
      logInfo('preview', '点击恢复默认预览图');
      this._resetMonitor();
    });
    this._els.zoomCompare.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    this._onZoomCompareTap = (e) => {
      if (e && e.cancelable) e.preventDefault();
      e.stopPropagation();
      const now = Date.now();
      if (now - this._zoomCompareAt < 350) return;
      this._zoomCompareAt = now;
      logInfo('preview', '放大页切换原图对比', store.compare ? '关闭对比' : '开启对比');
      store.update({ compare: !store.compare });
    };
    this._els.zoomCompare.addEventListener('click', this._onZoomCompareTap);
    this._els.zoomCompare.addEventListener('touchend', this._onZoomCompareTap, { passive: false });
    this._onZoomCloseControl = (e) => {
      if (e && e.cancelable) e.preventDefault();
      e.stopPropagation();
      const now = Date.now();
      if (now - this._zoomControlAt < 350) return;
      this._zoomControlAt = now;
      logInfo('preview', '点击关闭按钮退出预览');
      this._closeZoom();
    };
    for (const el of [this._els.zoomClose, this._els.zoomCloseBtn]) {
      if (!el) continue;
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      el.addEventListener('click', this._onZoomCloseControl);
      el.addEventListener('touchend', this._onZoomCloseControl, { passive: false });
    }
    this._els.stage.addEventListener('click', (e) => {
      const now = Date.now();
      if (now < (this._suppressStageClickUntil || 0)) return;
      if (this._zoomOpen) {
        if (e.target.closest('[data-role="zoomClose"], [data-role="zoomCloseBtn"]')) {
          this._onZoomCloseControl(e);
          return;
        }
        if (e.target.closest('[data-role="zoomCompare"]')) {
          this._onZoomCompareTap(e);
          return;
        }
        if (e.target === this._els.canvas || e.target === this._els.stage) this._toggleZoomMagnify();
        return;
      }
      if (!this._hasDrawn || !this._width || !this._height) return;
      this._openZoom();
    });
    this._onZoomKey = (e) => {
      if (this._zoomOpen && e.key === 'Escape') {
        e.preventDefault();
        this._closeZoom();
      }
    };
    document.addEventListener('keydown', this._onZoomKey);
    this._onNavCloseZoom = () => this._closeZoom();
    document.addEventListener('a7clut:navigation', this._onNavCloseZoom);
    this._onSubpageShown = (ev) => {
      this._closeZoom();
      if (ev && ev.detail && ev.detail.sub === 'preview') this._refreshVisiblePreview();
    };
    document.addEventListener('a7clut:subpage-shown', this._onSubpageShown);

    this._unsub = store.subscribe((_s, detail) => this._onStore(detail));
    this._syncControls(true);
    logInfo('preview', '组件初始化', { asset: LutConfig.preview.linearAsset });
    this._loadMonitor();
  }

  disconnectedCallback() {
    if (this._unsub) this._unsub();
    if (this._renderTimer) clearTimeout(this._renderTimer);
    this._renderTimer = null;
    this._debounceStart = 0;
    if (this._onZoomKey) document.removeEventListener('keydown', this._onZoomKey);
    if (this._onNavCloseZoom) document.removeEventListener('a7clut:navigation', this._onNavCloseZoom);
    if (this._onSubpageShown) document.removeEventListener('a7clut:subpage-shown', this._onSubpageShown);
    this._closeZoom();
  }

  _openZoom() {
    if (!this._els.stage) return;
    this._zoomOpen = true;
    this._zoomMagnified = false;
    this._suppressStageClickUntil = 0;
    this._zoomCompareAt = 0;
    this._zoomControlAt = 0;
    this._els.stage.classList.add('is-zoom-open');
    this._els.stage.classList.remove('is-magnified');
    this._els.stage.setAttribute('role', 'dialog');
    this._els.stage.setAttribute('aria-label', '滤镜预览放大');
    this._updateMeta();
    if (this._els.zoomTip) this._els.zoomTip.textContent = '点击图片切换 2× 放大';
    try { this._els.stage.scrollTop = 0; this._els.stage.scrollLeft = 0; } catch (_) {}
    document.body.classList.add('lut-zoom-lock');
    logInfo('preview', '打开预览放大', `${this._width}×${this._height}`);
    try { this._els.zoomClose.focus({ preventScroll: true }); } catch (_) {}
  }

  _centerZoomView() {
    const st = this._els.stage;
    if (!st || !this._zoomOpen || !this._zoomMagnified) return;
    const apply = () => {
      if (!this._zoomOpen || !this._zoomMagnified) return;
      st.scrollLeft = Math.max(0, Math.round((st.scrollWidth - st.clientWidth) / 2));
      st.scrollTop = Math.max(0, Math.round((st.scrollHeight - st.clientHeight) / 2));
    };
    apply();
    requestAnimationFrame(() => {
      apply();
      requestAnimationFrame(apply);
    });
    setTimeout(apply, 60);
  }

  _toggleZoomMagnify() {
    if (!this._zoomOpen) return;
    this._zoomMagnified = !this._zoomMagnified;
    this._els.stage.classList.toggle('is-magnified', this._zoomMagnified);
    if (this._els.zoomTip) {
      this._els.zoomTip.textContent = this._zoomMagnified ? '点击图片恢复适应屏幕' : '点击图片切换 2× 放大';
    }
    if (this._zoomMagnified) {
      this._centerZoomView();
    } else {
      try { this._els.stage.scrollTop = 0; this._els.stage.scrollLeft = 0; } catch (_) {}
    }
    logInfo('preview', '切换预览放大倍率', this._zoomMagnified ? '2×（默认居中）' : '适应屏幕');
  }

  _closeZoom() {
    if (!this._zoomOpen) return;
    this._zoomOpen = false;
    this._zoomMagnified = false;
    this._suppressStageClickUntil = Date.now() + 350;
    this._els.stage.classList.remove('is-zoom-open', 'is-magnified');
    this._els.stage.removeAttribute('role');
    this._els.stage.removeAttribute('aria-label');
    document.body.classList.remove('lut-zoom-lock');
    logInfo('preview', '退出预览放大');
  }

  _findLook() {
    const { pack, look } = store.getSelected();
    return { pack, look };
  }

  _syncControls(rebuildSelects = false) {
    const packs = (store.packs || []).filter((p) => p.valid && p.entries && p.entries.length);
    const { pack, look } = this._findLook();

    if (rebuildSelects) {
      if (!packs.length) {
        this._els.pack.innerHTML = '<option value="">暂无可用滤镜包</option>';
      } else {
        this._els.pack.innerHTML = packs.map((p) =>
          `<option value="${esc(p.id)}">${esc(p.name)}</option>`
        ).join('');
      }
      if (pack) {
        this._els.pack.value = pack.id;
        this._els.look.innerHTML = pack.entries.map((e) =>
          `<option value="${e.slot}">${e.slot}. ${esc(e.name)}${e.code ? ` · ${esc(e.code)}` : ''}</option>`
        ).join('');
        this._els.look.value = String(look ? look.slot : pack.entries[0].slot);
        this._els.look.disabled = false;
      } else {
        this._els.look.innerHTML = '<option value="">—</option>';
        this._els.look.disabled = true;
      }
    }

    this._paintStrength(store.strength);

    const compare = !!store.compare;
    this._els.compare.setAttribute('aria-pressed', compare ? 'true' : 'false');
    this._els.compare.classList.toggle('active', compare);
    this._els.compare.textContent = compare ? '对比中 · 原图' : '原图对比';
    if (this._els.source) {
      const custom = getCustomMonitor();
      this._els.source.textContent = this._sourceLabel || '';
      this._els.resetMonitor.hidden = !custom;
    }
    this._updateMeta();
  }

  _paintStrength(v) {
    const s = Math.max(0, Math.min(1, Number(v) || 0));
    const pct = Math.round(s * 100);
    if (this._els.strength) {
      if (Number(this._els.strength.value) !== pct) this._els.strength.value = String(pct);
      this._els.strength.style.setProperty('--fill', `${pct}%`);
    }
    if (this._els.strengthOut) this._els.strengthOut.textContent = `${pct}%`;
  }

  _onStrengthFromSlider(commit) {
    const el = this._els.strength;
    if (!el) return;
    const v = Math.max(0, Math.min(100, Number(el.value) || 0)) / 100;
    this._paintStrength(v);
    const patch = { strength: v };
    const leftCompare = !!store.compare;
    if (leftCompare) patch.compare = false;
    this._forceNextRender = true;
    store.update(patch, { silent: !commit });
    if (commit) {
      this._strengthLogPending = true;
      logInfo('preview', '调整强度', `${Math.round(store.strength * 100)}%${leftCompare ? ' · 已自动关闭原图对比' : ''}`);
    }
  }

  _refreshVisiblePreview() {
    if (this._glLost || (this._gl && this._gl.gl && this._gl.gl.isContextLost())) {
      this._glLost = false;
      logInfo('preview', '预览页重新可见，WebGL 上下文已丢失，重新加载预览图');
      this._loadMonitor();
      return;
    }
    if (this._hasDrawn) {
      this._forceNextRender = true;
      this._renderNow(false);
    }
  }

  _bindCanvasEvents() {
    const cv = this._els.canvas;
    if (!cv) return;
    cv.addEventListener('webglcontextlost', (ev) => {
      ev.preventDefault();
      this._glLost = true;
      logWarn('preview', 'WebGL 上下文丢失，等待恢复');
    });
    cv.addEventListener('webglcontextrestored', () => {
      this._glLost = false;
      logInfo('preview', 'WebGL 上下文恢复，重新加载预览图');
      if (this.isConnected) this._loadMonitor();
    });
  }

  _updateMeta() {
    const { pack, look } = this._findLook();
    let text = '';
    if (pack && look) {
      const grid = look.hasGrid ? ' · 405 网格' : '';
      text = `${pack.name} · ${look.name}${look.code ? ` (${look.code})` : ''}${grid}`;
    } else {
      text = '请选择一个 Look';
    }
    if (this._lastMs && !store.compare) text += ` · ${this._lastMs} ms`;
    this._els.meta.textContent = text;
    if (this._els.source) this._els.source.textContent = this._sourceLabel || '';
    let tagText = '';
    if (store.compare) {
      tagText = '原图';
    } else if (look) {
      tagText = look.code || look.name || `#${look.slot}`;
    } else {
      tagText = '原图';
    }
    if (this._els.stageTag) {
      this._els.stageTag.textContent = tagText;
      this._els.stageTag.hidden = !store.compare && !look;
    }
    if (this._els.zoomCompare) {
      const on = !!store.compare;
      this._els.zoomCompare.textContent = tagText;
      this._els.zoomCompare.setAttribute('aria-pressed', on ? 'true' : 'false');
      this._els.zoomCompare.classList.toggle('is-on', on);
      const label = on ? '关闭对比，显示滤镜效果' : '对比原图';
      this._els.zoomCompare.setAttribute('aria-label', label);
      this._els.zoomCompare.setAttribute('title', label);
    }
  }

  _onStore(detail) {
    const keys = Object.keys(detail || {});
    const rebuild = keys.some((k) => ['packs', 'selectedPackId', 'selectedLookSlot'].includes(k));
    const strengthChanged = keys.includes('strength');
    const compareChanged = keys.includes('compare');
    if (strengthChanged) this._forceNextRender = true;
    this._syncControls(rebuild);
    if (compareChanged) {
      this._renderNow(false);
    } else if (rebuild || strengthChanged) {
      this._scheduleRender();
    }
  }

  _showMsg(text) {
    this._els.msg.textContent = text;
    this._els.msg.hidden = false;
  }

  _hideMsg() {
    this._els.msg.hidden = true;
  }

  _scheduleRender() {
    // WebGL 渲染很便宜：直接交给 _renderNow 里的 rAF/_renderSeq 合并，拖动强度条时立即出画面。
    if (this._mode === 'linear_gl') {
      this._renderNow(false);
      return;
    }
    const now = (performance && performance.now) ? performance.now() : Date.now();
    if (this._renderTimer) clearTimeout(this._renderTimer);
    else this._debounceStart = now;
    const delay = Math.max(0, Math.min(
      LutConfig.preview.renderDebounceMs,
      (this._debounceStart || now) + 240 - now,
    ));
    this._renderTimer = setTimeout(() => {
      this._renderTimer = null;
      this._debounceStart = 0;
      this._renderNow(false);
    }, delay);
  }

  _freshCanvas() {
    if (this._gl) {
      try { this._gl.dispose(); } catch (_) {}
      this._gl = null;
    }
    const old = this._els.canvas;
    const fresh = old.cloneNode(false);
    fresh.width = 1;
    fresh.height = 1;
    old.replaceWith(fresh);
    this._els.canvas = fresh;
    this._ctx2d = null;
    this._imageData = null;
  }

  _draw(rgba) {
    const canvas = this._els.canvas;
    const ctx = this._ctx2d || (this._ctx2d = canvas.getContext('2d'));
    if (!ctx) throw new Error('2D 画布不可用');
    if (!this._imageData || this._imageData.width !== this._width || this._imageData.height !== this._height) {
      this._imageData = ctx.createImageData(this._width, this._height);
    }
    this._imageData.data.set(rgba);
    ctx.putImageData(this._imageData, 0, 0);
    this._hasDrawn = true;
    this._hideMsg();
    if (this._els.zoomHint) this._els.zoomHint.hidden = false;
  }

  _drawGl(compare, look, strength, key, t0) {
    const useCompare = compare || !look;
    const ok = this._gl.render(useCompare ? null : look, strength, {
      grid: LutConfig.preview.enableGrid,
      compare: useCompare,
    });
    if (!ok) throw new Error('WebGL 预览画布不可用');
    this._gl.gl.finish();
    this._lastMs = Math.max(0, Math.round(((performance && performance.now) ? performance.now() : Date.now()) - t0));
    this._lastKey = key;
    this._hasDrawn = true;
    this._hideMsg();
    if (this._els.zoomHint) this._els.zoomHint.hidden = false;
    this._updateMeta();
    if (look && !useCompare) {
      logDebug('preview', '2K 渲染完成', `${look.code || look.name || look.slot} · 强度 ${Math.round(strength * 100)}% · ${this._lastMs} ms`);
    }
    if (this._strengthLogPending) {
      this._strengthLogPending = false;
      logInfo('preview', '强度已应用', `${look ? (look.code || look.name || look.slot) : '原图'} · ${Math.round(strength * 100)}% · ${this._lastMs} ms · ${this._lastKey}`);
    }
  }

  _renderNow(force) {
    if (!this._width || !this._height) return;
    if (!this._gl && !this._linear && !this._srcRgba) return;
    if (this._glLost || (this._gl && this._gl.gl && this._gl.gl.isContextLost())) {
      this._glLost = true;
      logWarn('preview', 'WebGL 上下文不可用，跳过本次渲染');
      return;
    }

    const { pack, look } = this._findLook();
    const strength = store.strength;
    const compare = !!store.compare;
    const useForce = !!force || this._forceNextRender;
    this._forceNextRender = false;
    this._updateMeta();

    const useGL = this._mode === 'linear_gl' && !!this._gl;
    if (!useGL && !this._linear && !this._srcRgba) return;

    if (!look && !useGL) {
      const rgba = this._mode === 'linear' ? this._stockRgba : this._srcRgba.data;
      if (rgba) this._draw(rgba);
      return;
    }

    const key = [
      this._mode, this._width, this._height,
      pack ? pack.id : '-', look ? look.slot : '-', strength.toFixed(3),
      look && look.hasGrid ? 'g' : 'n', compare ? 'c' : 'v', this._sourceRevision || 0,
    ].join('|');

    if (!useForce && key === this._lastKey && this._hasDrawn) {
      if (!useGL && this._lastRgba) this._draw(this._lastRgba);
      return;
    }

    if (useGL) {
      const token = ++this._renderSeq;
      if (!this._hasDrawn) this._showMsg('2K 渲染中…');
      requestAnimationFrame(() => {
        if (token !== this._renderSeq) return;
        if (!this._gl || this._mode !== 'linear_gl') return;
        const t0 = (performance && performance.now) ? performance.now() : Date.now();
        try {
          this._drawGl(compare, look, strength, key, t0);
        } catch (e) {
          console.error(e);
          this._showMsg(`2K 渲染失败：${errText(e)}`);
          logError('preview', '2K 渲染失败', { look: look && (look.code || look.slot), error: errText(e) });
          toast(`渲染失败：${errText(e)}`, 'bad');
        }
      });
      return;
    }

    if (compare) {
      const rgba = this._mode === 'linear' ? this._stockRgba : this._srcRgba.data;
      if (rgba) this._draw(rgba);
      return;
    }

    const token = ++this._renderSeq;
    if (!this._hasDrawn) this._showMsg('渲染中…');
    requestAnimationFrame(() => {
      if (token !== this._renderSeq) return;
      if (!this._width || !this._height) return;
      const t0 = (performance && performance.now) ? performance.now() : Date.now();
      let rgba;
      try {
        if (this._mode === 'linear') {
          rgba = renderLinearPixels(this._linear, this._width, this._height, look, strength, {
            grid: LutConfig.preview.enableGrid,
          });
        } else {
          rgba = renderLookPixels(this._srcRgba.data, this._width, this._height, look, strength, {
            grid: LutConfig.preview.enableGrid,
          });
        }
        this._lastMs = Math.max(0, Math.round(((performance && performance.now) ? performance.now() : Date.now()) - t0));
        this._lastKey = key;
        this._lastRgba = rgba;
        this._draw(rgba);
        this._updateMeta();
        logDebug('preview', '渲染完成', `${look.code || look.name || look.slot} · 强度 ${Math.round(strength * 100)}% · ${this._lastMs} ms`);
        if (this._strengthLogPending) {
          this._strengthLogPending = false;
          logInfo('preview', '强度已应用', `${look ? (look.code || look.name || look.slot) : '原图'} · ${Math.round(strength * 100)}% · ${this._lastMs} ms · ${this._lastKey}`);
        }
      } catch (e) {
        console.error(e);
        this._showMsg(`渲染失败：${errText(e)}`);
        logError('preview', '渲染失败', { look: look && (look.code || look.slot), error: errText(e) });
        toast(`渲染失败：${errText(e)}`, 'bad');
      }
    });
  }

  _paintSendNotice(kind, text) {
    const el = this._els.sendNotice;
    if (!text) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.hidden = false;
    el.className = `lut-notice ${kind || 'info'}`.trim();
    el.textContent = text;
  }

  _paintSendConfirm() {
    const c = this._sendConfirmData;
    if (!c) {
      this._els.sendConfirm.hidden = true;
      return;
    }
    this._els.sendConfirm.hidden = false;
    this._els.sendConfirmText.textContent =
      `相机上已有同名包「${c.stem}.bin」${c.aliased ? '（旧版模块兼容包名）' : ''}，要用当前选中的滤镜包覆盖上传吗？`;
  }

  _paintSendButton() {
    const btn = this._els.sendToCamera;
    btn.disabled = this._sending;
    btn.textContent = this._sending ? '传输中…' : '传输到相机';
  }

  async _sendPack(overwrite = false) {
    if (this._sending) return;
    const { pack } = this._findLook();
    if (!pack) {
      this._paintSendNotice('warn', '请先选择一个本地滤镜包');
      return;
    }
    const bytes = getPackBytes(pack);
    if (!bytes || !bytes.length) {
      this._paintSendNotice('bad', '读取当前滤镜包字节失败');
      return;
    }
    const stem = getPackStem(pack);
    this._sending = true;
    this._sendConfirmData = null;
    this._paintSendConfirm();
    this._paintSendNotice('', '');
    this._paintSendButton();
    logInfo('preview', '传输到相机', `${stem}.bin · ${bytes.length} B · overwrite=${overwrite}`);
    try {
      const d = await uploadPackToCamera(pack, bytes, { stem, overwrite });
      const p = d.pack || {};
      const usedName = d.__uploadedName || p.name || stem;
      const baseMsg = `${d.overwritten || overwrite ? '已覆盖' : '已传输'} ${usedName}.bin 到相机（v${p.version || '?'}，${p.count != null ? p.count : '?'} Looks）`;
      const msg = d.__aliased
        ? `${baseMsg}；旧版相机模块不支持中文包名，已自动改用兼容包名，更新 导图与LUT.mod 后可保留中文名`
        : baseMsg;
      this._paintSendNotice('ok', msg);
      toast('已传输到相机', 'ok');
      logInfo('preview', '传输到相机成功', { msg, usedName, aliased: !!d.__aliased });
      document.dispatchEvent(new CustomEvent('a7clut:camera-updated', { detail: { name: usedName, overwritten: !!(d.overwritten || overwrite) } }));
    } catch (e) {
      if (e && e.code === 'exists') {
        const usedName = e.uploadName || stem;
        this._sendConfirmData = { stem: usedName, originalStem: stem, aliased: !!e.aliased, pack, bytes };
        this._paintSendConfirm();
        this._paintSendNotice('warn', `相机上已有同名包「${usedName}.bin」，请确认是否覆盖上传。`);
        logWarn('preview', '传输遇到同名包，等待覆盖确认', usedName);
      } else {
        const msg = cameraErrorText(e);
        this._paintSendNotice('bad', `传输失败：${msg}`);
        logError('preview', '传输到相机失败', { stem, error: msg });
        toast(`传输失败：${msg}`, 'bad');
      }
    } finally {
      this._sending = false;
      this._paintSendButton();
    }
  }

  async _loadSrgbFromSrc(src) {
    const img = await loadImageFromSrc(src);
    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    if (!sw || !sh) throw new Error('预览图尺寸无效');
    const scale = Math.min(LutConfig.preview.maxWidth / sw, LutConfig.preview.maxHeight / sh, 1);
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const ctx = off.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    this._width = w;
    this._height = h;
    this._srcRgba = ctx.getImageData(0, 0, w, h);
    this._linear = null;
    this._stockRgba = null;
    this._mode = 'srgb';
  }

  async _loadMonitor() {
    this._closeZoom();
    this._hasDrawn = false;
    this._lastKey = '';
    this._lastRgba = null;
    this._lastMs = 0;
    this._sourceRevision = (this._sourceRevision || 0) + 1;
    this._showMsg('加载预览图…');
    this._custom = getCustomMonitor();
    this._freshCanvas();
    this._bindCanvasEvents();
    logDebug('preview', '加载预览图', this._custom ? `自定义：${this._custom.name}` : '内置 camera-linear（2K WebGL）');
    this._syncControls(false);
    try {
      if (this._custom) {
        await this._loadSrgbFromSrc(this._custom.dataUrl);
        this._sourceLabel = `自定义预览图：${this._custom.name}`;
      } else {
        let glReady = false;
        if (LutConfig.preview.renderer !== 'cpu') {
          try {
            const data = await fetchMonitorBuffer(LutConfig.preview.linearAsset);
            const gl = new WebGLLinearRenderer(this._els.canvas);
            const dim = gl.uploadLinear(data.buffer);
            this._gl = gl;
            this._width = dim.width;
            this._height = dim.height;
            this._linear = null;
            this._srcRgba = null;
            this._stockRgba = null;
            this._mode = 'linear_gl';
            this._sourceLabel = `内置预览图：ARW 预解码 camera-linear ${dim.width}×${dim.height}（2K · WebGL）`;
            glReady = true;
            this._freshTimer = null;
            logInfo('preview', '2K WebGL 预览图就绪', `${dim.width}×${dim.height} · maxTex=${gl.maxTex}`);
          } catch (e) {
            logWarn('preview', '2K WebGL 初始化失败，回退 CPU 轻量预览图', errText(e));
            if (this._gl) {
              try { this._gl.dispose(); } catch (_) {}
              this._gl = null;
            }
            this._freshCanvas();
          }
        }
        if (!glReady) {
          try {
            const data = await fetchBuiltinLinear(LutConfig.preview.linearFallbackAsset);
            this._width = data.width;
            this._height = data.height;
            this._linear = data.linear;
            this._srcRgba = null;
            this._stockRgba = renderLinearAsStock(this._linear, this._width, this._height);
            this._mode = 'linear';
            this._sourceLabel = `内置预览图：ARW 预解码 camera-linear ${data.width}×${data.height}（CPU 回退）`;
          } catch (e) {
            logWarn('preview', 'camera-linear 预览图加载失败，回退 sRGB JPG', errText(e));
            await this._loadSrgbFromSrc(LutConfig.preview.asset);
            this._sourceLabel = '内置预览图（sRGB 回退）';
          }
        }
      }
      if (this._mode !== 'linear_gl') {
        this._els.canvas.width = this._width;
        this._els.canvas.height = this._height;
      }
      this._updateMeta();
      this._renderNow(true);
      logInfo('preview', '预览图就绪', `${this._mode} · ${this._width}×${this._height} · ${this._sourceLabel}`);
    } catch (e) {
      console.error(e);
      this._showMsg(`预览图加载失败：${errText(e)}`);
      logError('preview', '预览图加载失败', errText(e));
    }
  }

  async _replaceMonitor() {
    if (this._replacing) return;
    this._replacing = true;
    this._els.replaceMonitor.disabled = true;
    try {
      const picked = await pickImage();
      if (!picked) {
        logInfo('preview', '更换预览图已取消');
        return;
      }
      logInfo('preview', '选择预览图', `${picked.name} · ${picked.bytes.length} B`);
      this._showMsg('处理图片中…');
      const processed = await preprocessMonitorImage(picked.bytes);
      saveCustomMonitor(processed.dataUrl, picked.name || '自定义预览图');
      toast('已更换预览图', 'ok');
      logInfo('preview', '已保存自定义预览图', `${picked.name} · ${processed.dataUrl.length} chars`);
      this._custom = getCustomMonitor();
      await this._loadMonitor();
    } catch (e) {
      if (e && e.name === 'NotAllowedError') {
        toast('需要在系统文件选择器里允许选择图片', 'bad');
      } else {
        toast(`更换预览图失败：${errText(e)}`, 'bad');
      }
      logError('preview', '更换预览图失败', errText(e));
    } finally {
      this._replacing = false;
      this._els.replaceMonitor.disabled = false;
    }
  }

  async _resetMonitor() {
    if (this._replacing) return;
    clearCustomMonitor();
    this._custom = null;
    toast('已恢复内置 camera-linear 预览图', 'ok');
    logInfo('preview', '已恢复默认 camera-linear 预览图');
    await this._loadMonitor();
  }
}

if (!customElements.get('lut-preview')) {
  customElements.define('lut-preview', LutPreview);
}