// <lut-transfer-connect> 传图 · 连接相机（DLNA 64321）
import {
  getTransferState, getTransferConfig, connectCamera, disconnectCamera, resetTransferSession,
} from '../core/dlna.js';
import { scanQrAndConnect, connectFromPayload, inspectNfcPayload, getLastCameraLink, bleWakeAndConnect } from '../core/camera_link.js';
import { logInfo } from '../core/logger.js';
import { esc, toast } from './ui.js';
import { showNativeToast, pullPendingNfc } from '../core/bridge.js';

function fmtTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export class LutTransferConnect extends HTMLElement {
  connectedCallback() {
    if (this._inited) return;
    this._inited = true;
    this._busy = false;
    this.innerHTML = `
      <section class="lut-panel lut-transfer-connect">
        <div class="lut-panel-head">
          <div>
            <h2 class="lut-panel-title">连接相机（DLNA）</h2>
            <p class="lut-panel-desc">手机先连接相机热点（DIRECT-xxxx:ILCE-7C），相机停在「发送到智能手机 → 在智能手机上选择」。</p>
          </div>
        </div>
        <div class="lut-target-box">
          <span class="lut-target-label">相机 DLNA 地址</span>
          <b data-role="target">—</b>
          <button type="button" class="lut-linkbtn" data-role="edit">去设置修改</button>
        </div>
        <div class="lut-status" data-role="status"></div>
        <div class="lut-error-box" data-role="error" hidden></div>
        <div class="lut-link-box">
          <div class="lut-link-head">
            <b>快速连接</b>
            <span class="lut-hint">扫码：相机屏幕显示 Wi-Fi 二维码时使用；蓝牙：相机开启蓝牙后由 App 唤醒热点并连接；NFC：把手机贴近相机 N 标记（App 未打开也会拉起）。</span>
          </div>
          <div class="lut-actions-row">
            <button type="button" class="lut-btn primary" data-role="qr">扫码连接相机</button>
            <button type="button" class="lut-btn" data-role="ble">蓝牙唤醒并连接</button>
            <span class="lut-link-nfc" data-role="nfcHint">NFC：读取中…</span>
            <button type="button" class="lut-linkbtn" data-role="nfcFix">NFC 设置</button>
          </div>
          <div class="lut-status" data-role="linkStatus" hidden></div>
          <div class="lut-error-box" data-role="linkError" hidden></div>
        </div>
        <div class="lut-actions-row" data-role="actions">
          <button type="button" class="lut-btn primary" data-role="connect">连接并读取相册</button>
          <button type="button" class="lut-btn" data-role="gallery" hidden>查看相册</button>
          <button type="button" class="lut-btn ghost" data-role="disconnect" hidden>结束传输会话</button>
        </div>
        <p class="lut-hint">协议：${esc('DmsDescPush → X_TransferStart → XPushList / ContentDirectory')}，只读取缩略图列表；RAW 原图走相机 ORG 原始文件通道。</p>
      </section>
    `;
    this._linkBusy = false;
    this._linkStatus = '';
    this._linkError = '';
    this._els = {
      target: this.querySelector('[data-role="target"]'),
      status: this.querySelector('[data-role="status"]'),
      error: this.querySelector('[data-role="error"]'),
      connect: this.querySelector('[data-role="connect"]'),
      gallery: this.querySelector('[data-role="gallery"]'),
      disconnect: this.querySelector('[data-role="disconnect"]'),
      qr: this.querySelector('[data-role="qr"]'),
      ble: this.querySelector('[data-role="ble"]'),
      nfcHint: this.querySelector('[data-role="nfcHint"]'),
      nfcFix: this.querySelector('[data-role="nfcFix"]'),
      linkStatus: this.querySelector('[data-role="linkStatus"]'),
      linkError: this.querySelector('[data-role="linkError"]'),
    };
    this._els.connect.addEventListener('click', () => this._connect());
    this._els.disconnect.addEventListener('click', () => this._disconnect());
    this._els.gallery.addEventListener('click', () => this._goGallery());
    this._els.qr.addEventListener('click', () => this._scanQr());
    this._els.ble.addEventListener('click', () => this._bleConnect());
    if (this._els.nfcFix) this._els.nfcFix.addEventListener('click', () => {
      try {
        if (window.AndroidLut && typeof window.AndroidLut.openNfcSettings === 'function') window.AndroidLut.openNfcSettings();
        else toast('请到系统设置 → NFC 中查看', 'info');
      } catch (_) {}
    });
    this.querySelector('[data-role="edit"]').addEventListener('click', () => {
      this.dispatchEvent(new CustomEvent('a7clut:navigate', { bubbles: true, detail: { settings: true } }));
    });
    this._onTransfer = () => this._render();
    document.addEventListener('a7clut:transfer', this._onTransfer);
    this._onNfc = (ev) => {
      if (window.__lastNfcConsumed) return;
      window.__lastNfcConsumed = true;
      this._handleNfc(ev && ev.detail ? ev.detail : {});
    };
    document.addEventListener('a7clut:nfc-tag', this._onNfc);
    this._onBleLog = (ev) => {
      const d = (ev && ev.detail) || {};
      if (d.message) {
        logInfo('ble', 'wake.log', d.message);
        if (this._linkBusy) this._setLinkStatus(d.message);
      }
    };
    document.addEventListener('a7clut:ble-log', this._onBleLog);
    this._renderNfcHint();
    logInfo('transfer-connect', 'mounted', '');
    this._render();
    // 冷启动/页面前到达的 NFC 标签：挂载后主动领取并连接
    const pendingNfc = pullPendingNfc();
    if (pendingNfc) {
      window.__lastNfcConsumed = true;
      setTimeout(() => this._handleNfc(pendingNfc), 0);
    }
  }

  disconnectedCallback() {
    if (this._onTransfer) document.removeEventListener('a7clut:transfer', this._onTransfer);
    if (this._onNfc) document.removeEventListener('a7clut:nfc-tag', this._onNfc);
    if (this._onBleLog) document.removeEventListener('a7clut:ble-log', this._onBleLog);
  }

  _renderNfcHint() {
    if (!this._els || !this._els.nfcHint) return;
    let text = 'NFC：把手机贴近相机 N 标记（未开 App 也会拉起）';
    let ok = false;
    try {
      if (window.AndroidLut && typeof window.AndroidLut.nfcStatus === 'function') {
        const raw = window.AndroidLut.nfcStatus();
        const st = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!st.available) text = 'NFC：本机没有 NFC 硬件';
        else if (!st.enabled) text = 'NFC：系统 NFC 未开启（请到系统设置打开）';
        else {
          const defPkg = String(st.defaultPackage || '');
          const self = String(st.self || 'com.chanhf.a7clut');
          const label = String(st.defaultLabel || defPkg);
          if (defPkg && defPkg !== self && defPkg !== 'android') {
            text = `NFC：系统默认由「${label}」处理，请点「NFC 设置」或在 默认应用→打开链接 里清除它`;
          } else if (defPkg === 'android') {
            text = 'NFC：贴相机 N 标记后请选「索创」（可勾选始终）';
            ok = true;
          } else {
            text = 'NFC：已就绪，贴相机 N 标记（未开 App 也会拉起）';
            ok = true;
          }
        }
      }
    } catch (_) {}
    this._els.nfcHint.textContent = text;
    this._els.nfcHint.classList.toggle('is-ok', ok);
  }

  _setLinkStatus(text) {
    this._linkStatus = text || '';
    if (this._els && this._els.linkStatus) {
      this._els.linkStatus.hidden = !this._linkStatus;
      this._els.linkStatus.textContent = this._linkStatus;
      this._els.linkStatus.className = 'lut-status is-busy';
    }
  }

  _setLinkError(text) {
    this._linkError = text || '';
    if (this._els && this._els.linkError) {
      this._els.linkError.hidden = !this._linkError;
      this._els.linkError.textContent = this._linkError;
    }
  }

  async _runLink(fn, okMessage) {
    if (this._linkBusy || this._busy) return;
    this._linkBusy = true;
    this._linkError = '';
    this._render();
    let res = { ok: false, error: '连接失败' };
    try {
      res = await fn({ onStatus: (s) => { this._setLinkStatus(s); this._render(); } });
    } catch (e) {
      res = { ok: false, error: e.message || String(e) };
    }
    this._linkBusy = false;
    this._linkStatus = '';
    if (this._els.linkStatus) this._els.linkStatus.hidden = true;
    this._render();
    if (res && res.ok) {
      this._setLinkError('');
      toast(okMessage || res.message || '连接成功', 'ok');
      this._goGallery(true);
      return;
    }
    if (res && res.cancelled) {
      logInfo('transfer-connect', 'link.cancel', '');
      return;
    }
    const err = (res && res.error) || '连接失败';
    this._setLinkError(err);
    toast(err, 'error', 4200);
  }

  _scanQr() {
    return this._runLink(({ onStatus }) => scanQrAndConnect({
      onStatus,
      onDlnaStart: () => this._goGallery(true),
    }), '扫码连接成功，正在打开相册');
  }

  _bleConnect() {
    this._ensureConnectHistory();
    return this._runLink(({ onStatus }) => bleWakeAndConnect({
      onStatus,
      onDlnaStart: () => this._goGallery(true),
    }), '蓝牙唤醒成功，正在打开相册');
  }

  /** 让连接页先进入历史栈：这样连接成功后 replace 成相册，按返回键能回到传图首页而不是直接退出 App */
  _ensureConnectHistory() {
    this.dispatchEvent(new CustomEvent('a7clut:navigate', {
      bubbles: true,
      detail: { tab: 'transfer', sub: 'transfer-connect' },
    }));
  }

  _handleNfc(nativePayload) {
    this._ensureConnectHistory();
    window.__lastNfcConsumed = true;
    const { parsed, records, techShort, isFeliCa } = inspectNfcPayload(nativePayload);
    const n = records.length;
    if (!parsed) {
      if (n === 0 && isFeliCa) {
        logInfo('transfer-connect', 'nfc.bleTrigger', `tech=${techShort.join(',')}`);
        showNativeToast('检测到相机 NFC，正在通过蓝牙唤醒热点…');
        return this._bleConnect();
      }
      const types = records.map((r) => r.type).filter(Boolean).join(', ') || '无 NDEF';
      const techText = techShort.length ? `；技术=${techShort.join(',')}` : '';
      const err = `读到 NFC 标签（${n} 条记录：${types}${techText}），但不是可识别的相机连接数据；原始内容已写入调试日志`;
      this._setLinkError(err);
      showNativeToast('NFC 标签已读取，但未识别出连接信息');
      return;
    }
    showNativeToast('已识别相机 NFC，正在连接…');
    return this._runLink(({ onStatus }) => connectFromPayload(parsed, {
      onStatus,
      onDlnaStart: () => this._goGallery(true),
    }), 'NFC 连接成功，正在打开相册');
  }

  _goGallery(replaceHistory = false) {
    this.dispatchEvent(new CustomEvent('a7clut:navigate', {
      bubbles: true,
      detail: { tab: 'transfer', sub: 'transfer-gallery', replace: !!replaceHistory },
    }));
  }

  async _connect() {
    if (this._busy) return;
    this._busy = true;
    this._render();
    const p = connectCamera();
    // 立刻切到相册二级页：读取过程中每读到一批照片就直接显示（边读边看）
    this._goGallery(true);
    const ok = await p;
    this._busy = false;
    this._render();
    if (ok) {
      const st = getTransferState();
      toast(`已读取 ${st.items.length} 张照片（最新日期在前）`, 'ok');
    } else {
      toast(getTransferState().lastError || '连接失败', 'error', 4000);
    }
  }

  async _disconnect() {
    if (this._busy) return;
    this._busy = true;
    this._render();
    await disconnectCamera();
    this._busy = false;
    resetTransferSession();
    logInfo('transfer-connect', 'disconnected', '');
    toast('已结束传输会话', 'ok');
    this._render();
  }

  _render() {
    if (!this._els) return;
    const st = getTransferState();
    const c = getTransferConfig();
    this._els.target.textContent = `${c.ip}:${c.port}`;
    const busy = this._busy || st.connecting || this._linkBusy;
    this._els.connect.disabled = busy;
    this._els.connect.textContent = busy ? (st.busyText || '正在连接相机…') : (st.connected ? '重新连接并刷新' : '连接并读取相册');
    this._els.qr.disabled = busy;
    this._els.qr.textContent = this._linkBusy ? (this._linkStatus || '处理中…') : (st.connecting ? '正在读取…' : '扫码连接相机');
    this._els.ble.disabled = busy;
    this._els.ble.textContent = this._linkBusy ? (this._linkStatus || '处理中…') : '蓝牙唤醒并连接';
    this._els.connect.hidden = st.connected && !busy && false;
    this._els.gallery.hidden = !st.connected;
    this._els.disconnect.hidden = !st.connected;
    this._els.disconnect.disabled = busy;
    let status = '';
    let cls = '';
    if (busy) {
      status = st.busyText || '正在连接相机…';
      cls = 'is-busy';
    } else if (st.connected) {
      status = `已连接 · 共 ${st.items.length} 张照片 · 读取于 ${fmtTime(st.loadedAt)}`;
      cls = 'is-ok';
    } else if (st.lastError) {
      status = '未连接';
      cls = 'is-error';
    } else {
      status = '未连接';
    }
    this._els.status.textContent = status;
    this._els.status.className = `lut-status ${cls}`.trim();
    const err = st.lastError || '';
    this._els.error.hidden = !err;
    this._els.error.textContent = err;
  }
}
customElements.define('lut-transfer-connect', LutTransferConnect);