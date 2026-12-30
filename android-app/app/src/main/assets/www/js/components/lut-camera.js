// <lut-camera> 相机 LUT 管理：连接相机 7790 网页服务，读取/删除/上传 LUT 包
import { LutConfig } from '../config.js';
import { store } from '../core/store.js';
import { httpRequest } from '../core/bridge.js';
import { logInfo, logWarn, logError, logDebug } from '../core/logger.js';
import { getPackBytes, getPackStem } from '../core/packs.js';
import { uploadPackToCamera } from '../core/camera_api.js';
import { swapZvlookEntries, removeZvlookEntry } from '../core/zvlook.js';
import { esc, fmtSize, toast, errText } from './ui.js';

function readCameraOrder() {
  try {
    const raw = localStorage.getItem(LutConfig.local.cameraOrderKey) || '[]';
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.map(String).filter(Boolean) : [];
  } catch (_) {
    return [];
  }
}

function writeCameraOrder(names) {
  try {
    localStorage.setItem(LutConfig.local.cameraOrderKey, JSON.stringify(names));
  } catch (_) {}
}

function applyCameraOrder(packs) {
  const order = readCameraOrder();
  if (!order.length) return packs;
  const rank = new Map(order.map((name, i) => [name, i]));
  return packs
    .map((p, i) => ({ p, i }))
    .sort((a, b) => {
      const ra = rank.has(a.p.name) ? rank.get(a.p.name) : 1e6 + a.i;
      const rb = rank.has(b.p.name) ? rank.get(b.p.name) : 1e6 + b.i;
      return ra - rb;
    })
    .map((x) => x.p);
}

export class LutCamera extends HTMLElement {
  connectedCallback() {
    if (this._inited) return;
    this._inited = true;

    this._connected = false;
    this._busy = false;
    this._managing = false;
    this._info = null;
    this._packs = [];
    this._active = '';
    this._detail = null;
    this._detailLoading = null;
    this._noticeObj = null;
    this._confirm = null; // {mode:'delete'|'overwrite', ...}
    this._uploading = false;
    this._lookBusy = false;

    this.innerHTML = `
      <section class="lut-card">
        <header class="lut-card-head">
          <div>
            <h2 class="lut-card-title">相机 LUT 管理（7790）</h2>
            <p class="lut-card-sub" data-role="status">未连接 · 连上相机 Wi-Fi 后使用</p>
          </div>
          <div class="lut-head-actions">
            <button type="button" class="lut-btn ghost small" data-role="manage" hidden>管理</button>
            <button type="button" class="lut-btn small" data-role="refresh" hidden>刷新</button>
          </div>
        </header>

        <div class="lut-target-box">
          <span class="lut-target-label">相机 LUT 服务地址</span>
          <b data-role="target">—</b>
          <button type="button" class="lut-linkbtn" data-role="edit">去设置修改</button>
        </div>
        <div class="lut-row lut-row-wrap">
          <button type="button" class="lut-btn teal small" data-role="connect">连接并读取</button>
          <button type="button" class="lut-btn ghost small" data-role="disconnect" hidden>断开</button>
        </div>

        <div class="lut-notice" data-role="notice" hidden></div>
        <div class="lut-confirm-modal" data-role="confirm" hidden>
          <div class="lut-confirm-dialog" role="alertdialog" aria-modal="true" aria-label="确认操作">
            <h3 class="lut-confirm-title" data-role="confirmTitle">确认操作</h3>
            <p class="lut-confirm-text" data-role="confirmText"></p>
            <div class="actions">
              <button type="button" class="lut-btn small" data-role="confirmNo">取消</button>
              <button type="button" class="lut-btn danger small" data-role="confirmYes">确认</button>
            </div>
          </div>
        </div>
        <div data-role="body"></div>
      </section>
    `;

    this._els = {
      status: this.querySelector('[data-role="status"]'),
      manage: this.querySelector('[data-role="manage"]'),
      refresh: this.querySelector('[data-role="refresh"]'),
      target: this.querySelector('[data-role="target"]'),
      edit: this.querySelector('[data-role="edit"]'),
      connect: this.querySelector('[data-role="connect"]'),
      disconnect: this.querySelector('[data-role="disconnect"]'),
      notice: this.querySelector('[data-role="notice"]'),
      confirm: this.querySelector('[data-role="confirm"]'),
      confirmTitle: this.querySelector('[data-role="confirmTitle"]'),
      confirmText: this.querySelector('[data-role="confirmText"]'),
      confirmYes: this.querySelector('[data-role="confirmYes"]'),
      confirmNo: this.querySelector('[data-role="confirmNo"]'),
      body: this.querySelector('[data-role="body"]'),
    };

    this._els.connect.addEventListener('click', () => this._connect());
    this._els.disconnect.addEventListener('click', () => this._disconnect());
    this._els.manage.addEventListener('click', () => {
      if (!this._connected) return;
      this._managing = !this._managing;
      this._confirm = null;
      this._paintConfirm();
      this._paintManageButton();
      logInfo('camera', this._managing ? '进入管理' : '退出管理');
      if (this._managing) {
        const managed = this._managedPackName();
        if (managed) {
          this._loadDetail(managed).catch((e) => this._notice('bad', this._cameraErrText(e)));
        } else {
          this._detail = null;
          logInfo('camera', '管理模式下未找到与预览匹配的相机包');
        }
      } else {
        this._detail = null;
      }
      this._paintBody();
    });
    this._els.refresh.addEventListener('click', () => this._refresh());
    this._els.edit.addEventListener('click', () => {
      this.dispatchEvent(new CustomEvent('a7clut:navigate', { bubbles: true, detail: { settings: true } }));
    });
    this._els.confirmYes.addEventListener('click', () => this._confirmYes());
    this._els.confirmNo.addEventListener('click', () => this._cancelConfirm());
    this._els.confirm.addEventListener('click', (ev) => {
      if (ev.target === this._els.confirm) this._cancelConfirm();
    });
    this._onConfirmKey = (ev) => {
      if (this._confirm && ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        this._cancelConfirm();
      }
    };
    document.addEventListener('keydown', this._onConfirmKey, true);
    this._els.body.addEventListener('click', (ev) => this._onBodyClick(ev));

    this._unsub = store.subscribe((_s, detail) => {
      if (detail && (detail.packs || 'selectedPackId' in detail)) this._paintBody();
      if (detail && 'selectedPackId' in detail && this._connected && this._managing) {
        const managed = this._managedPackName();
        if (managed) this._loadDetail(managed).catch((e) => this._notice('bad', this._cameraErrText(e)));
        else this._detail = null;
        this._paintBody();
      }
      if (detail && 'camera' in detail) {
        this._paintTarget();
        if (this._connected) {
          this._connected = false;
          this._info = null;
          this._packs = [];
          this._active = '';
          this._detail = null;
          this._detailLoading = null;
          this._confirm = null;
          this._notice('info', '相机地址已更新，请重新点击「连接并读取」');
          this._paintAll();
        }
      }
    });
    this._onCameraUpdated = () => {
      if (this._connected && !this._busy) this._refresh();
    };
    document.addEventListener('a7clut:camera-updated', this._onCameraUpdated);
    this._paintAll();
  }

  disconnectedCallback() {
    if (this._unsub) this._unsub();
    if (this._onCameraUpdated) document.removeEventListener('a7clut:camera-updated', this._onCameraUpdated);
    if (this._onConfirmKey) document.removeEventListener('keydown', this._onConfirmKey, true);
  }

  _base() {
    return `http://${store.camera.ip}:${store.camera.port}`;
  }

  _managedPackName() {
    const packs = this._packs || [];
    if (!packs.length) return '';
    const sel = (store.packs || []).find((p) => p.id === store.selectedPackId);
    if (sel) {
      const stem = getPackStem(sel).toLowerCase();
      const hit = packs.find((p) => String(p.name || '').toLowerCase() === stem);
      if (hit) return hit.name;
    }
    const active = packs.find((p) => p.active);
    return active ? active.name : '';
  }

  async _api(method, path, { body = null, headers = {} } = {}) {
    const h = { ...headers };
    if (store.camera.token) h['X-Cam-Token'] = store.camera.token;
    logDebug('camera', 'api 请求', `${method} ${path}${body ? ` · ${body.length} B` : ''}`);
    const resp = await httpRequest({
      method,
      url: this._base() + path,
      headers: h,
      body,
      timeoutMs: LutConfig.camera.timeoutMs,
    });
    logDebug('camera', 'api 响应', `${method} ${path} · status=${resp.status} · ${resp.bytes ? resp.bytes.length : 0} B`);
    let data = null;
    if (resp.text) {
      try { data = JSON.parse(resp.text); } catch (_) {}
    }
    if (resp.ok && (!data || data.ok !== false)) {
      return data || {};
    }
    const err = new Error(
      (data && (data.message || data.error)) ||
      resp.error ||
      (resp.status ? `HTTP ${resp.status}` : '请求失败')
    );
    err.code = (data && (data.code || data.error)) || (resp.status === 401 ? 'bad_token' : (resp.status === 409 ? 'exists' : ''));
    err.status = resp.status || 0;
    logWarn('camera', 'api 失败', `${method} ${path} · status=${err.status} · code=${err.code || '-'} · ${err.message}`);
    throw err;
  }

  _cameraErrText(e) {
    if (!e) return '未知错误';
    if (e.code === 'bad_token') {
      return '相机要求口令：请输入 SD 卡 ZVC/CONFIG.TXT 里的 6 位口令后重试';
    }
    if (e.code === 'sd_not_mounted') return 'SD 卡未挂载：请检查相机里的 SD 卡';
    if (e.code === 'exists') return '相机上已有同名包，需要确认覆盖';
    if (e.code === 'bad_name') return e.message || '相机不接受该包名';
    if (e.code === 'raw_unsupported') return e.message || '相机模块不支持读取原始包，请更新 导图与LUT.mod';
    if (e.code === 'sd_io') return `相机读写 SD 卡失败：${e.message || e}`;
    if (e.status === 0 || /网络请求失败|Failed to fetch|NetworkError/i.test(e.message || '')) {
      return `连接失败：请确认已连上相机 Wi-Fi、IP/端口正确、相机端「导图与LUT」模块已启用（${e.message || e}）`;
    }
    return errText(e);
  }

  _notice(kind, text) {
    this._noticeObj = text ? { kind, text } : null;
    const el = this._els.notice;
    if (!text) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.hidden = false;
    el.className = `lut-notice ${kind}`.trim();
    el.textContent = text;
  }

  _paintConfirm() {
    const c = this._confirm;
    if (!c) {
      this._els.confirm.hidden = true;
      return;
    }
    const opening = this._els.confirm.hidden;
    this._els.confirm.hidden = false;
    if (c.mode === 'delete') {
      const warn = c.active ? '这是当前正在使用的包，删除后将回落到其它包。' : '';
      this._els.confirmTitle.textContent = '删除相机 LUT 包';
      this._els.confirmText.textContent = `再次确认从相机 SD 卡删除整包「${c.name}.bin」吗？${warn}`;
      this._els.confirmYes.textContent = '确认删除';
    } else if (c.mode === 'deleteLook') {
      this._els.confirmTitle.textContent = '删除相机曲线';
      this._els.confirmText.textContent = `再次确认从相机包「${c.packName}.bin」删除曲线「${c.lookName}」（第 ${c.slot} 条）吗？删除后会写回相机 SD 卡。`;
      this._els.confirmYes.textContent = '确认删除';
    } else {
      this._els.confirmTitle.textContent = '覆盖上传相机包';
      this._els.confirmText.textContent = `相机上已有同名包「${c.stem}.bin」，确认覆盖上传吗？`;
      this._els.confirmYes.textContent = '覆盖上传';
    }
    if (opening) {
      setTimeout(() => {
        if (this._confirm && this._els && this._els.confirmNo) this._els.confirmNo.focus();
      }, 0);
    }
  }

  _cancelConfirm() {
    this._confirm = null;
    this._paintConfirm();
    this._notice('', '');
  }

  _paintTarget() {
    if (!this._els || !this._els.target) return;
    const ip = (store.camera && store.camera.ip) || LutConfig.camera.defaultIp;
    const port = (store.camera && store.camera.port) || LutConfig.camera.defaultPort;
    const tokenOn = !!(store.camera && store.camera.token);
    this._els.target.textContent = `http://${ip}:${port}${tokenOn ? ' · 带口令' : ' · 免口令'}`;
  }

  _paintManageButton() {
    const btn = this._els.manage;
    if (!btn) return;
    btn.hidden = !this._connected;
    btn.textContent = this._managing ? '完成' : '管理';
    btn.classList.toggle('primary', this._managing);
  }

  _paintStatus() {
    if (!this._connected) {
      this._els.status.textContent = '未连接 · 连上相机 Wi-Fi 后使用';
      this._els.disconnect.hidden = true;
      this._els.refresh.hidden = true;
      this._els.manage.hidden = true;
      return;
    }
    const info = this._info || {};
    const parts = [`已连接 ${store.camera.ip}:${store.camera.port}`];
    if ('sd_mounted' in info) parts.push(`SD ${info.sd_mounted ? '已挂载' : '未挂载'}`);
    if (info.dir) parts.push(`目录 ${info.dir}`);
    if ('token_required' in info) parts.push(`口令 ${info.token_required ? '已启用' : '未启用'}`);
    this._els.status.textContent = parts.join(' · ');
    this._els.disconnect.hidden = false;
    this._els.refresh.hidden = false;
    this._paintManageButton();
  }

  _paintBody() {
    if (!this._connected) {
      this._els.body.innerHTML = '';
      return;
    }
    const localPacks = (store.packs || []).filter((p) => p.valid);
    const options = localPacks.map((p) =>
      `<option value="${esc(p.id)}">${esc(p.name)}（${p.count} Look）</option>`
    ).join('');
    const activeText = this._active ? ` · 相机当前使用：<b>${esc(this._active)}</b>` : '';
    const managedName = this._managing ? this._managedPackName() : '';

    const rows = this._packs.length ? this._packs.map((p, idx) => {
      const badges = [];
      const isManaged = this._managing && p.name === managedName;
      if (p.active) badges.push('<span class="lut-badge accent">当前使用</span>');
      if (isManaged) badges.push('<span class="lut-badge accent">管理中</span>');
      if (!p.valid) badges.push('<span class="lut-badge danger">校验失败</span>');
      if (p.valid && p.version === 1) badges.push('<span class="lut-badge warn">旧版</span>');
      if (p.valid && p.version) badges.push(`<span class="lut-badge">v${p.version}</span>`);
      const manageOps = isManaged ? `
        <button type="button" class="lut-btn small lut-arrow-btn" data-action="moveUp" data-name="${esc(p.name)}" aria-label="上移" title="上移" ${idx === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="lut-btn small lut-arrow-btn" data-action="moveDown" data-name="${esc(p.name)}" aria-label="下移" title="下移" ${idx === this._packs.length - 1 ? 'disabled' : ''}>↓</button>
      ` : '';
      const expanded = !!(this._detail && this._detail.name === p.name);
      const loading = this._detailLoading === p.name;
      const canDetail = !this._managing || isManaged;
      return `
        <div class="lut-cam-item${expanded ? ' open' : ''}${isManaged ? ' is-managed' : ''}">
          <div class="lut-cam-row">
            <div class="lut-cam-info">
              <span class="lut-cam-name">${esc(p.name)}</span>
              <span class="lut-cam-meta">${badges.join('')}${p.size ? `<span class="lut-size">${fmtSize(p.size)}</span>` : ''}</span>
            </div>
            <div class="lut-cam-ops">
              ${manageOps}
              ${canDetail ? `<button type="button" class="lut-btn small${expanded ? ' primary' : ''}" data-action="detail" data-name="${esc(p.name)}" aria-expanded="${expanded ? 'true' : 'false'}">详情</button>` : ''}
              ${this._managing ? '' : `<button type="button" class="lut-btn danger small" data-action="delete" data-name="${esc(p.name)}" data-active="${p.active ? '1' : '0'}" title="删除整个相机包">删除</button>`}
            </div>
          </div>
          ${expanded ? this._inlineDetailHtml(this._detail) : ''}
          ${loading ? '<div class="lut-cam-detail lut-cam-inline"><p class="lut-hint">正在读取 Look 列表…</p></div>' : ''}
        </div>`;
    }).join('') : '<p class="lut-empty">相机 SD 卡 ZVC 文件夹里还没有 LUT 包</p>';

    this._els.body.innerHTML = `
      <div class="lut-cam-upload">
        <label class="lut-field grow">
          <span>上传本机滤镜包到相机</span>
          <select class="lut-select" data-role="uploadPack" ${localPacks.length ? '' : 'disabled'}>
            ${options || '<option value="">暂无可用本地包</option>'}
          </select>
        </label>
        <button type="button" class="lut-btn primary small" data-action="upload" ${localPacks.length && !this._uploading ? '' : 'disabled'}>
          ${this._uploading ? '上传中…' : '上传到相机'}
        </button>
      </div>
      <p class="lut-hint">相机上的包（${this._packs.length}）${activeText}</p>
      ${this._managing ? `<p class="lut-hint">管理只展开预览中的包${managedName ? `「${esc(managedName)}」` : '（当前预览包未在相机中找到）'}，其他包保持收起；包内 ↑/↓ 与删除分别调整或移除单条曲线，预览页删除才删整包；排序会同步到相机（LookPicker 按此顺序显示）。</p>` : ''}
      <div class="lut-cam-list">${rows}</div>
    `;
  }

  _inlineDetailHtml(p) {
    const looks = Array.isArray(p.looks) ? p.looks : [];
    if (!looks.length) {
      return '<div class="lut-cam-detail lut-cam-inline"><p class="lut-empty">没有 Look 明细</p></div>';
    }
    const canDeleteLook = this._managing && p.name === this._managedPackName();
    const rows = looks.map((l, i) => {
      const slot = i + 1;
      const name = l.name || l.code || `Look ${slot}`;
      return `
        <div class="lut-cam-look-row">
          <span class="lut-cam-look-name">${esc(name)}</span>
          <div class="lut-cam-ops">
            <button type="button" class="lut-btn small lut-arrow-btn" data-action="lookUp" data-name="${esc(p.name)}" data-slot="${slot}" aria-label="上移" title="上移" ${this._lookBusy || slot === 1 ? 'disabled' : ''}>↑</button>
            <button type="button" class="lut-btn small lut-arrow-btn" data-action="lookDown" data-name="${esc(p.name)}" data-slot="${slot}" aria-label="下移" title="下移" ${this._lookBusy || slot === looks.length ? 'disabled' : ''}>↓</button>
            ${canDeleteLook ? `<button type="button" class="lut-btn danger small" data-action="deleteLook" data-name="${esc(p.name)}" data-slot="${slot}" data-look-name="${esc(name)}" title="删除该曲线" ${this._lookBusy || looks.length <= 1 ? 'disabled' : ''}>删除</button>` : ''}
          </div>
        </div>`;
    }).join('');
    return `<div class="lut-cam-detail lut-cam-inline"><div class="lut-cam-look-list">${rows}</div></div>`;
  }

  _paintAll() {
    this._paintTarget();
    this._paintStatus();
    this._paintNotice();
    this._paintConfirm();
    this._paintBody();
  }

  _paintNotice() {
    const n = this._noticeObj;
    const el = this._els.notice;
    if (!n) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.hidden = false;
    el.className = `lut-notice ${n.kind}`.trim();
    el.textContent = n.text;
  }

  _setBusy(v, label) {
    this._busy = v;
    this._els.connect.disabled = v;
    this._els.connect.textContent = v ? (label || '连接中…') : (this._connected ? '重新连接' : '连接并读取');
  }

  async _connect() {
    if (this._busy) return;
    const ip = (store.camera && store.camera.ip) || LutConfig.camera.defaultIp;
    const port = Number((store.camera && store.camera.port) || LutConfig.camera.defaultPort);
    const token = String((store.camera && store.camera.token) || '').trim();
    this._notice('', '');
    this._confirm = null;
    this._paintConfirm();
    logInfo('camera', '连接', `${ip}:${port} · token=${token ? '有' : '无'}`);
    this._setBusy(true, '连接中…');
    try {
      const info = await this._api('GET', '/api/v1/info');
      this._info = info;
      this._connected = true;
      store.update({ cameraConnected: true, cameraInfo: info }, { silent: true });
      await this._loadPacks();
      await this._adoptCameraOrderIfNeeded();
      await this._enqueueOrderSync();
      if (info && info.sd_mounted === false) {
        this._notice('warn', '已连接，但相机 SD 卡未挂载');
        logWarn('camera', '连接成功但 SD 未挂载', info);
      } else if (info && info.web_assets === false) {
        this._notice('warn', '已连接；SD 卡 ZVC 文件夹缺少网页文件（INDEX.HTM / APP.JS / STYLE.CSS）');
        logWarn('camera', '连接成功但缺网页文件', info);
      } else {
        this._notice('ok', `已连接相机 · 读取到 ${this._packs.length} 个包`);
        logInfo('camera', '连接成功', `packs=${this._packs.length} · active=${this._active || '-'}`);
      }
      toast('已连接相机', 'ok');
    } catch (e) {
      this._connected = false;
      this._info = null;
      this._packs = [];
      this._detail = null;
      this._detailLoading = null;
      store.update({ cameraConnected: false, cameraInfo: null, cameraPacks: [] }, { silent: true });
      this._notice('bad', this._cameraErrText(e));
      logError('camera', '连接失败', this._cameraErrText(e));
    } finally {
      this._setBusy(false);
      this._paintAll();
    }
  }

  _disconnect() {
    logInfo('camera', '断开连接', `${store.camera.ip}:${store.camera.port}`);
    this._connected = false;
    this._managing = false;
    this._info = null;
    this._packs = [];
    this._active = '';
    this._detail = null;
    this._detailLoading = null;
    this._confirm = null;
    this._notice('info', '已断开（相机端不受影响）');
    store.update({ cameraConnected: false, cameraInfo: null, cameraPacks: [], cameraActive: '' }, { silent: true });
    this._paintAll();
  }

  async _fetchCameraOrder() {
    try {
      const d = await this._api('GET', '/api/v1/order');
      return Array.isArray(d.names) ? d.names.map(String).filter(Boolean) : [];
    } catch (e) {
      if (e && (e.status === 404 || e.status === 501)) {
        logDebug('camera', '相机模块不支持顺序同步');
        return null;
      }
      logWarn('camera', '读取相机顺序失败', e && e.message ? e.message : e);
      return null;
    }
  }

  async _putCameraOrder(names) {
    try {
      const body = names.map(String).filter(Boolean).join('\n');
      await this._api('PUT', '/api/v1/order', {
        body,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
      logInfo('camera', '相机顺序已同步', body.replace(/\n/g, ',') || '（空）');
      return true;
    } catch (e) {
      if (e && (e.status === 404 || e.status === 501)) {
        logDebug('camera', '相机模块不支持顺序同步，仅保留 App 内顺序');
        return false;
      }
      logWarn('camera', '相机顺序同步失败', e && e.message ? e.message : e);
      return false;
    }
  }

  _enqueueOrderSync() {
    const names = this._packs.map((p) => p.name);
    writeCameraOrder(names);
    this._orderSync = (this._orderSync || Promise.resolve())
      .then(() => (this._connected ? this._putCameraOrder(names) : false))
      .catch((e) => {
        logWarn('camera', '顺序同步异常', e && e.message ? e.message : e);
        return false;
      });
    return this._orderSync;
  }

  async _adoptCameraOrderIfNeeded() {
    if (readCameraOrder().length) return;
    const remote = await this._fetchCameraOrder();
    if (!remote || !remote.length) return;
    const have = new Set(this._packs.map((p) => p.name));
    const names = remote.filter((n) => have.has(n));
    if (!names.length) return;
    writeCameraOrder(names);
    this._packs = applyCameraOrder(this._packs);
    store.update({ cameraPacks: this._packs, cameraActive: this._active }, { silent: true });
    logInfo('camera', '采用相机已有顺序', names.join(','));
  }

  async _loadPacks() {
    const data = await this._api('GET', '/api/v1/packs');
    const raw = Array.isArray(data.packs) ? data.packs : [];
    this._packs = applyCameraOrder(raw);
    this._active = data.active || '';
    store.update({ cameraPacks: this._packs, cameraActive: this._active }, { silent: true });
    this._paintBody();
  }

  async _refresh() {
    if (!this._connected || this._busy) return;
    logInfo('camera', '刷新列表');
    this._setBusy(true, '刷新中…');
    try {
      const info = await this._api('GET', '/api/v1/info');
      this._info = info;
      store.update({ cameraInfo: info }, { silent: true });
      await this._loadPacks();
      if (this._detail && this._packs.some((p) => p.name === this._detail.name)) {
        await this._loadDetail(this._detail.name);
      } else {
        this._detail = null;
        this._detailLoading = null;
      }
      this._notice('ok', `已刷新 · 相机上有 ${this._packs.length} 个包`);
    } catch (e) {
      if (e && (e.code === 'bad_token' || e.status === 401)) {
        this._connected = false;
      }
      this._notice('bad', this._cameraErrText(e));
    } finally {
      this._setBusy(false);
      this._paintAll();
    }
  }

  async _loadDetail(name) {
    this._detailLoading = name;
    this._detail = null;
    this._paintBody();
    try {
      const data = await this._api('GET', `/api/v1/packs/${encodeURIComponent(name)}`);
      if (this._detailLoading !== name) return;
      this._detail = data.pack || null;
      logDebug('camera', '展开包详情', `${name} · ${(this._detail && this._detail.looks ? this._detail.looks.length : 0)} Looks`);
    } finally {
      if (this._detailLoading === name) {
        this._detailLoading = null;
        this._paintBody();
      }
    }
  }

  _onBodyClick(ev) {
    if (!this._connected) return;
    const target = ev.target.closest('[data-action]');
    if (!target) return;
    const action = target.getAttribute('data-action');
    if (action === 'detail') {
      const name = target.getAttribute('data-name');
      if (!name || this._detailLoading === name) return;
      if (this._managing && name !== this._managedPackName()) return;
      if (this._detail && this._detail.name === name) {
        this._detail = null;
        this._notice('', '');
        logInfo('camera', '收起包详情', name);
        this._paintBody();
        return;
      }
      this._notice('', '');
      logInfo('camera', '展开包详情', name);
      this._loadDetail(name).catch((e) => this._notice('bad', `读取包详情失败：${this._cameraErrText(e)}`));
      return;
    }
    if (action === 'lookUp' || action === 'lookDown') {
      const name = target.getAttribute('data-name');
      const slot = Number(target.getAttribute('data-slot')) || 0;
      this._moveCameraLook(name, slot, action === 'lookUp' ? -1 : 1);
      return;
    }
    if (action === 'deleteLook') {
      if (!this._managing) return;
      const name = target.getAttribute('data-name');
      const slot = Number(target.getAttribute('data-slot')) || 0;
      const lookName = target.getAttribute('data-look-name') || `第 ${slot} 条`;
      const detailHere = this._detail && this._detail.name === name ? this._detail : null;
      const looks = detailHere && Array.isArray(detailHere.looks) ? detailHere.looks : [];
      if (looks.length <= 1) {
        this._notice('warn', '包内至少保留 1 条曲线，不能删除最后一条');
        return;
      }
      this._notice('', '');
      logInfo('camera', '点击删除曲线（待确认）', `${name} · slot ${slot} · ${lookName}`);
      this._confirm = { mode: 'deleteLook', name, packName: name, slot, lookName };
      this._paintConfirm();
      return;
    }
    if (action === 'moveUp' || action === 'moveDown') {
      if (!this._managing) return;
      const name = target.getAttribute('data-name');
      const i = this._packs.findIndex((p) => p.name === name);
      const j = i + (action === 'moveUp' ? -1 : 1);
      if (i < 0 || j < 0 || j >= this._packs.length) return;
      const next = this._packs.slice();
      const tmp = next[i];
      next[i] = next[j];
      next[j] = tmp;
      this._packs = next;
      this._enqueueOrderSync();
      logInfo('camera', '调整显示顺序', `${name} · ${action === 'moveUp' ? '上移' : '下移'}`);
      this._paintBody();
      return;
    }
    if (action === 'delete') {
      if (this._managing) return;
      const name = target.getAttribute('data-name');
      const active = target.getAttribute('data-active') === '1';
      this._confirm = { mode: 'delete', name, active };
      this._paintConfirm();
      return;
    }
    if (action === 'upload') {
      this._startUpload();
    }
  }

  async _getPackRaw(name) {
    const headers = {};
    if (store.camera.token) headers['X-Cam-Token'] = store.camera.token;
    const path = `/api/v1/packs/${encodeURIComponent(name)}?raw=1`;
    const resp = await httpRequest({
      method: 'GET',
      url: this._base() + path,
      headers,
      timeoutMs: LutConfig.camera.timeoutMs,
    });
    if (!resp.ok) {
      let code = '';
      let msg = resp.error || `HTTP ${resp.status}`;
      try {
        const j = JSON.parse(resp.text || '{}');
        code = j.error || '';
        msg = j.message || msg;
      } catch (_) {}
      const err = new Error(msg);
      err.code = code;
      err.status = resp.status || 0;
      throw err;
    }
    const magic = resp.bytes && resp.bytes.length >= 8
      ? String.fromCharCode(...resp.bytes.subarray(0, 8))
      : '';
    if (magic !== 'ZVLOOK01') {
      const err = new Error('相机端「导图与LUT.mod」不支持读取原始 .bin，请升级模块');
      err.code = 'raw_unsupported';
      throw err;
    }
    return resp.bytes;
  }

  async _moveCameraLook(name, slot, delta) {
    if (!this._connected || this._lookBusy || !name || !slot) return;
    const nextSlot = slot + delta;
    const total = this._detail && this._detail.name === name && Array.isArray(this._detail.looks)
      ? this._detail.looks.length : 0;
    if (nextSlot < 1 || (total && nextSlot > total)) return;
    this._lookBusy = true;
    this._notice('info', `正在读取相机包「${name}.bin」并调整第 ${slot} / ${nextSlot} 位…`);
    this._paintBody();
    try {
      const raw = await this._getPackRaw(name);
      const nextBytes = swapZvlookEntries(raw, slot - 1, nextSlot - 1);
      await this._api('PUT', `/api/v1/packs/${encodeURIComponent(name)}?overwrite=1`, {
        body: nextBytes,
        headers: { 'Content-Type': 'application/octet-stream' },
      });
      logInfo('camera', '调整相机包内 Look 顺序', `${name} · slot ${slot} → ${nextSlot}`);
      await this._loadPacks();
      await this._loadDetail(name);
      this._notice('ok', `已调整相机包「${name}.bin」内 Look 顺序：第 ${nextSlot} 位`);
      toast('已更新相机内 Look 顺序', 'ok');
    } catch (e) {
      this._notice('bad', `调整相机包内 Look 顺序失败：${this._cameraErrText(e)}`);
      logError('camera', '调整相机包内 Look 顺序失败', { name, slot, nextSlot, error: this._cameraErrText(e) });
    } finally {
      this._lookBusy = false;
      this._paintBody();
    }
  }

  async _confirmYes() {
    const c = this._confirm;
    this._confirm = null;
    this._paintConfirm();
    if (!c) return;
    if (c.mode === 'delete') {
      await this._deletePack(c.name);
      return;
    }
    if (c.mode === 'deleteLook') {
      await this._deleteCameraLook(c.name, c.slot, c.lookName);
      return;
    }
    if (c.mode === 'overwrite') {
      await this._uploadPack(c.pack, c.bytes, true);
    }
  }

  async _deleteCameraLook(name, slot, lookName) {
    if (!this._connected || this._lookBusy || !name || !slot) return;
    if (this._detail && this._detail.name === name && Array.isArray(this._detail.looks)
        && this._detail.looks.length <= 1) {
      this._notice('warn', '包内至少保留 1 条曲线，不能删除最后一条');
      return;
    }
    this._lookBusy = true;
    this._notice('info', `正在读取相机包「${name}.bin」并删除第 ${slot} 条曲线…`);
    this._paintBody();
    try {
      const raw = await this._getPackRaw(name);
      const nextBytes = removeZvlookEntry(raw, slot - 1);
      await this._api('PUT', `/api/v1/packs/${encodeURIComponent(name)}?overwrite=1`, {
        body: nextBytes,
        headers: { 'Content-Type': 'application/octet-stream' },
      });
      logInfo('camera', '删除相机包内曲线', `${name} · slot ${slot}${lookName ? ` · ${lookName}` : ''}`);
      await this._loadPacks();
      await this._loadDetail(name);
      this._notice('ok', `已删除相机包「${name}.bin」第 ${slot} 条曲线${lookName ? `「${lookName}」` : ''}，并写回 SD 卡`);
      toast('已删除相机内该曲线', 'ok');
    } catch (e) {
      this._notice('bad', `删除相机内曲线失败：${this._cameraErrText(e)}`);
      logError('camera', '删除相机内曲线失败', { name, slot, lookName, error: this._cameraErrText(e) });
    } finally {
      this._lookBusy = false;
      this._paintBody();
    }
  }

  async _deletePack(name) {
    logInfo('camera', '删除相机包', name);
    try {
      const d = await this._api('DELETE', `/api/v1/packs/${encodeURIComponent(name)}`);
      let msg = `已删除 ${d.deleted || name}`;
      if (d.was_active) {
        msg += d.fallback ? `；当前包已回落到 ${d.fallback}` : '；已无剩余包，已写空 look.conf';
      }
      if (this._detail && this._detail.name === name) {
        this._detail = null;
        this._detailLoading = null;
      }
      writeCameraOrder(readCameraOrder().filter((x) => x !== name));
      this._notice('ok', msg);
      logInfo('camera', '删除成功', msg);
      await this._loadPacks();
      await this._enqueueOrderSync();
      this._paintAll();
    } catch (e) {
      this._notice('bad', `删除失败：${this._cameraErrText(e)}`);
      logError('camera', '删除失败', { name, error: this._cameraErrText(e) });
      this._paintAll();
    }
  }

  async _startUpload() {
    if (this._uploading || !this._connected) return;
    const sel = this._els.body.querySelector('[data-role="uploadPack"]');
    const packId = sel ? sel.value : '';
    const pack = (store.packs || []).find((p) => p.id === packId);
    if (!pack) {
      this._notice('bad', '请先选择要上传的本地滤镜包');
      return;
    }
    const bytes = getPackBytes(pack);
    if (!bytes.length) {
      this._notice('bad', '读取本地包字节失败');
      return;
    }
    await this._uploadPack(pack, bytes, false);
  }

  async _uploadPack(pack, bytes, overwrite) {
    if (this._uploading) return;
    const stem = getPackStem(pack);
    logInfo('camera', '上传相机包', { stem, bytes: bytes.length, overwrite });
    this._uploading = true;
    this._notice('', '');
    this._paintBody();
    try {
      const d = await uploadPackToCamera(pack, bytes, { stem, overwrite });
      const p = d.pack || {};
      const usedName = d.__uploadedName || p.name || stem;
      const baseMsg = `${d.overwritten || overwrite ? '已覆盖' : '上传成功'} ${usedName}.bin（v${p.version || '?'}，${p.count != null ? p.count : '?'} Looks）`;
      const msg = d.__aliased
        ? `${baseMsg}；旧版相机模块不支持中文包名，已自动改用兼容包名，更新 导图与LUT.mod 后可保留中文名`
        : baseMsg;
      this._notice('ok', msg);
      logInfo('camera', '上传成功', { name: usedName, aliased: !!d.__aliased, overwritten: !!(d.overwritten || overwrite), count: p.count });
      if (p.name || usedName) this._detail = p.looks ? { ...p, name: usedName } : null;
      this._paintBody();
      await this._loadPacks();
      await this._enqueueOrderSync();
      toast('已上传到相机', 'ok');
    } catch (e) {
      if (e && e.code === 'exists') {
        const usedName = e.uploadName || stem;
        this._confirm = { mode: 'overwrite', pack, bytes, stem: usedName, originalStem: stem, aliased: !!e.aliased };
        this._paintConfirm();
        this._notice('warn', `相机上已有同名包「${usedName}.bin」${e.aliased ? '（旧版模块兼容包名）' : ''}，请确认是否覆盖。`);
        logWarn('camera', '上传遇到同名包，等待覆盖确认', usedName);
      } else {
        this._notice('bad', `上传失败：${this._cameraErrText(e)}`);
        logError('camera', '上传失败', { stem, error: this._cameraErrText(e) });
      }
    } finally {
      this._uploading = false;
      this._paintAll();
    }
  }
}

if (!customElements.get('lut-camera')) {
  customElements.define('lut-camera', LutCamera);
}