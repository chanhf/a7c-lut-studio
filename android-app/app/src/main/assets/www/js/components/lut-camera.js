// <lut-camera> 相机 LUT 管理：连接相机 7790 网页服务，读取/删除/上传 LUT 包
import { LutConfig } from '../config.js';
import { store } from '../core/store.js';
import { httpRequest } from '../core/bridge.js';
import { logInfo, logWarn, logError, logDebug } from '../core/logger.js';
import { getPackBytes, getPackStem } from '../core/packs.js';
import { esc, fmtSize, toast, errText } from './ui.js';

export class LutCamera extends HTMLElement {
  connectedCallback() {
    if (this._inited) return;
    this._inited = true;

    this._connected = false;
    this._busy = false;
    this._info = null;
    this._packs = [];
    this._active = '';
    this._detail = null;
    this._noticeObj = null;
    this._confirm = null; // {mode:'delete'|'overwrite', ...}
    this._uploading = false;

    this.innerHTML = `
      <section class="lut-card">
        <header class="lut-card-head">
          <div>
            <h2 class="lut-card-title">相机 LUT 管理（7790）</h2>
            <p class="lut-card-sub" data-role="status">未连接 · 连上相机 Wi-Fi 后使用</p>
          </div>
          <button type="button" class="lut-btn small" data-role="refresh" hidden>刷新</button>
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
        <div class="lut-inline-confirm" data-role="confirm" hidden>
          <span data-role="confirmText"></span>
          <div class="actions">
            <button type="button" class="lut-btn danger small" data-role="confirmYes">确认</button>
            <button type="button" class="lut-btn small" data-role="confirmNo">取消</button>
          </div>
        </div>
        <div data-role="body"></div>
        <div data-role="detail"></div>
      </section>
    `;

    this._els = {
      status: this.querySelector('[data-role="status"]'),
      refresh: this.querySelector('[data-role="refresh"]'),
      target: this.querySelector('[data-role="target"]'),
      edit: this.querySelector('[data-role="edit"]'),
      connect: this.querySelector('[data-role="connect"]'),
      disconnect: this.querySelector('[data-role="disconnect"]'),
      notice: this.querySelector('[data-role="notice"]'),
      confirm: this.querySelector('[data-role="confirm"]'),
      confirmText: this.querySelector('[data-role="confirmText"]'),
      confirmYes: this.querySelector('[data-role="confirmYes"]'),
      confirmNo: this.querySelector('[data-role="confirmNo"]'),
      body: this.querySelector('[data-role="body"]'),
      detail: this.querySelector('[data-role="detail"]'),
    };

    this._els.connect.addEventListener('click', () => this._connect());
    this._els.disconnect.addEventListener('click', () => this._disconnect());
    this._els.refresh.addEventListener('click', () => this._refresh());
    this._els.edit.addEventListener('click', () => {
      this.dispatchEvent(new CustomEvent('a7clut:navigate', { bubbles: true, detail: { settings: true } }));
    });
    this._els.confirmYes.addEventListener('click', () => this._confirmYes());
    this._els.confirmNo.addEventListener('click', () => {
      this._confirm = null;
      this._paintConfirm();
      this._notice('', '');
    });
    this._els.body.addEventListener('click', (ev) => this._onBodyClick(ev));
    this._els.detail.addEventListener('click', (ev) => this._onDetailClick(ev));

    this._unsub = store.subscribe((_s, detail) => {
      if (detail && detail.packs) this._paintBody();
      if (detail && 'camera' in detail) {
        this._paintTarget();
        if (this._connected) {
          this._connected = false;
          this._info = null;
          this._packs = [];
          this._active = '';
          this._detail = null;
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
  }

  _base() {
    return `http://${store.camera.ip}:${store.camera.port}`;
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
    err.code = (data && data.code) || (resp.status === 401 ? 'bad_token' : (resp.status === 409 ? 'exists' : ''));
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
    this._els.confirm.hidden = false;
    if (c.mode === 'delete') {
      const warn = c.active ? '这是当前正在使用的包，删除后将回落到其它包。' : '';
      this._els.confirmText.textContent = `确认从相机 SD 卡删除「${c.name}.bin」吗？${warn}`;
      this._els.confirmYes.textContent = '确认删除';
    } else {
      this._els.confirmText.textContent = `相机上已有同名包「${c.stem}.bin」，确认覆盖上传吗？`;
      this._els.confirmYes.textContent = '覆盖上传';
    }
  }

  _paintTarget() {
    if (!this._els || !this._els.target) return;
    const ip = (store.camera && store.camera.ip) || LutConfig.camera.defaultIp;
    const port = (store.camera && store.camera.port) || LutConfig.camera.defaultPort;
    const tokenOn = !!(store.camera && store.camera.token);
    this._els.target.textContent = `http://${ip}:${port}${tokenOn ? ' · 带口令' : ' · 免口令'}`;
  }

  _paintStatus() {
    if (!this._connected) {
      this._els.status.textContent = '未连接 · 连上相机 Wi-Fi 后使用';
      this._els.disconnect.hidden = true;
      this._els.refresh.hidden = true;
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

    const rows = this._packs.length ? this._packs.map((p) => {
      const badges = [];
      if (p.active) badges.push('<span class="lut-badge accent">当前使用</span>');
      if (!p.valid) badges.push('<span class="lut-badge danger">校验失败</span>');
      if (p.valid && p.version === 1) badges.push('<span class="lut-badge warn">旧版</span>');
      if (p.valid && p.version) badges.push(`<span class="lut-badge">v${p.version}</span>`);
      return `
        <div class="lut-cam-row">
          <div class="lut-cam-info">
            <span class="lut-cam-name">${esc(p.name)}</span>
            <span class="lut-cam-meta">${badges.join('')}${p.size ? `<span class="lut-size">${fmtSize(p.size)}</span>` : ''}</span>
          </div>
          <div class="lut-cam-ops">
            <button type="button" class="lut-btn small" data-action="detail" data-name="${esc(p.name)}">详情</button>
            <button type="button" class="lut-btn danger small" data-action="delete" data-name="${esc(p.name)}" data-active="${p.active ? '1' : '0'}">删除</button>
          </div>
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
      <div class="lut-cam-list">${rows}</div>
    `;
  }

  _paintDetail() {
    const p = this._detail;
    if (!p) {
      this._els.detail.innerHTML = '';
      return;
    }
    const looks = Array.isArray(p.looks) ? p.looks : [];
    const table = looks.length ? `
      <div class="lut-table-wrap">
        <table class="lut-table">
          <thead><tr><th>#</th><th>短码</th><th>名称</th><th>反差/高光/阴影</th><th>饱和</th><th>淡化</th><th>网格</th></tr></thead>
          <tbody>
            ${looks.map((l, i) => {
              const a = l.adjust || {};
              return `<tr>
                <td>${i + 1}</td><td>${esc(l.code || '-')}</td><td>${esc(l.name || '-')}</td>
                <td>${esc([a.contrast, a.highlights, a.shadows].join(' / '))}</td>
                <td>${esc(a.saturation)}</td><td>${esc(a.fade)}</td><td>${l.grid ? '是' : '否'}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>` : '<p class="lut-empty">没有 Look 明细</p>';

    this._els.detail.innerHTML = `
      <div class="lut-cam-detail">
        <div class="lut-row lut-row-between lut-row-wrap">
          <b>${esc(p.name)}.bin</b>
          <div class="lut-head-actions">
            <button type="button" class="lut-btn danger small" data-action="deleteDetail" data-name="${esc(p.name)}" data-active="${p.active ? '1' : '0'}">删除</button>
            <button type="button" class="lut-btn ghost small" data-action="closeDetail">收起</button>
          </div>
        </div>
        <div class="lut-cam-meta">
          <span class="lut-badge ${p.valid ? 'ok' : 'danger'}">${p.valid ? '校验通过' : `校验失败：${esc(p.error || 'bad_pack')}`}</span>
          ${p.version ? `<span class="lut-badge">v${p.version}</span>` : ''}
          ${p.count != null ? `<span class="lut-badge">${p.count} Look</span>` : ''}
          ${p.active ? '<span class="lut-badge accent">当前使用</span>' : ''}
        </div>
        ${table}
      </div>
    `;
  }

  _paintAll() {
    this._paintTarget();
    this._paintStatus();
    this._paintNotice();
    this._paintConfirm();
    this._paintBody();
    this._paintDetail();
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
    this._info = null;
    this._packs = [];
    this._active = '';
    this._detail = null;
    this._confirm = null;
    this._notice('info', '已断开（相机端不受影响）');
    store.update({ cameraConnected: false, cameraInfo: null, cameraPacks: [], cameraActive: '' }, { silent: true });
    this._paintAll();
  }

  async _loadPacks() {
    const data = await this._api('GET', '/api/v1/packs');
    this._packs = Array.isArray(data.packs) ? data.packs : [];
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
      if (this._detail) {
        const name = this._detail.name;
        if (this._packs.some((p) => p.name === name)) await this._loadDetail(name);
        else this._detail = null;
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
    const data = await this._api('GET', `/api/v1/packs/${encodeURIComponent(name)}`);
    this._detail = data.pack || null;
    this._paintDetail();
  }

  _onBodyClick(ev) {
    if (!this._connected) return;
    const target = ev.target.closest('[data-action]');
    if (!target) return;
    const action = target.getAttribute('data-action');
    if (action === 'detail') {
      const name = target.getAttribute('data-name');
      this._notice('', '');
      this._loadDetail(name).catch((e) => this._notice('bad', this._cameraErrText(e)));
      return;
    }
    if (action === 'delete') {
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

  _onDetailClick(ev) {
    const target = ev.target.closest('[data-action]');
    if (!target) return;
    const action = target.getAttribute('data-action');
    if (action === 'closeDetail') {
      this._detail = null;
      this._paintDetail();
      return;
    }
    if (action === 'deleteDetail') {
      const name = target.getAttribute('data-name');
      const active = target.getAttribute('data-active') === '1';
      this._notice('', '');
      this._confirm = { mode: 'delete', name, active };
      this._paintConfirm();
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
    if (c.mode === 'overwrite') {
      await this._uploadPack(c.pack, c.bytes, true);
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
      if (this._detail && this._detail.name === name) this._detail = null;
      this._notice('ok', msg);
      logInfo('camera', '删除成功', msg);
      await this._loadPacks();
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
      const url = `/api/v1/packs/${encodeURIComponent(stem)}${overwrite ? '?overwrite=1' : ''}`;
      const d = await this._api('PUT', url, {
        body: bytes,
        headers: { 'Content-Type': 'application/octet-stream' },
      });
      const p = d.pack || {};
      this._notice('ok', `${d.overwritten || overwrite ? '已覆盖' : '上传成功'} ${p.name || stem}.bin（v${p.version || '?'}，${p.count != null ? p.count : '?'} Looks）`);
      logInfo('camera', '上传成功', { name: p.name || stem, overwritten: !!(d.overwritten || overwrite), count: p.count });
      if (p.name) this._detail = p.looks ? p : null;
      this._paintDetail();
      await this._loadPacks();
      toast('已上传到相机', 'ok');
    } catch (e) {
      if (e && e.code === 'exists') {
        this._confirm = { mode: 'overwrite', pack, bytes, stem };
        this._paintConfirm();
        this._notice('warn', `相机上已有同名包「${stem}.bin」，请确认是否覆盖。`);
        logWarn('camera', '上传遇到同名包，等待覆盖确认', stem);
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