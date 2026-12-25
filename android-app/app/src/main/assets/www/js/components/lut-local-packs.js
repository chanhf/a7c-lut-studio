// <lut-local-packs> 本地滤镜包：内置示例 + 本机导入 .bin + 删除（带确认）
import { store } from '../core/store.js';
import { loadAllPacks, importPackBytes, removeLocalPack, getPackStem } from '../core/packs.js';
import { pickBin } from '../core/bridge.js';
import { logInfo, logWarn, logError } from '../core/logger.js';
import { esc, fmtSize, toast, errText } from './ui.js';

export class LutLocalPacks extends HTMLElement {
  connectedCallback() {
    if (this._inited) return;
    this._inited = true;

    this._busy = false;
    this._notice = null; // {kind, text}
    this._confirm = null; // {mode:'delete'|'overwrite', id?, name?, bytes?}

    this.innerHTML = `
      <section class="lut-card">
        <header class="lut-card-head">
          <div>
            <h2 class="lut-card-title">本地滤镜包</h2>
            <p class="lut-card-sub">点包切换预览，展开后可选择具体 Look</p>
          </div>
          <button type="button" class="lut-btn primary small" data-role="import">导入 .bin</button>
        </header>
        <div class="lut-notice" data-role="notice" hidden></div>
        <div class="lut-inline-confirm" data-role="confirm" hidden>
          <span data-role="confirmText"></span>
          <div class="actions">
            <button type="button" class="lut-btn danger small" data-role="confirmYes">确认</button>
            <button type="button" class="lut-btn small" data-role="confirmNo">取消</button>
          </div>
        </div>
        <div class="lut-pack-list" data-role="list"></div>
      </section>
    `;

    this._els = {
      importBtn: this.querySelector('[data-role="import"]'),
      notice: this.querySelector('[data-role="notice"]'),
      confirm: this.querySelector('[data-role="confirm"]'),
      confirmText: this.querySelector('[data-role="confirmText"]'),
      confirmYes: this.querySelector('[data-role="confirmYes"]'),
      confirmNo: this.querySelector('[data-role="confirmNo"]'),
      list: this.querySelector('[data-role="list"]'),
    };

    this._els.importBtn.addEventListener('click', () => this._import());
    this._els.confirmYes.addEventListener('click', () => this._confirmYes());
    this._els.confirmNo.addEventListener('click', () => this._cancelConfirm());
    this._els.list.addEventListener('click', (ev) => this._onListClick(ev));

    this._unsub = store.subscribe((_s, detail) => {
      const keys = Object.keys(detail || {});
      if (keys.some((k) => ['packs', 'selectedPackId', 'selectedLookSlot'].includes(k))) {
        this._render();
      }
    });
    this._render();
    logInfo('local-packs', '组件初始化', `packs=${(store.packs || []).length}`);
  }

  disconnectedCallback() {
    if (this._unsub) this._unsub();
  }

  _setBusy(v) {
    this._busy = v;
    this._els.importBtn.disabled = v;
    this._els.importBtn.textContent = v ? '处理中…' : '导入 .bin';
  }

  _setNotice(kind, text) {
    this._notice = text ? { kind, text } : null;
    this._paintNotice();
  }

  _paintNotice() {
    const n = this._notice;
    if (!n) {
      this._els.notice.hidden = true;
      this._els.notice.textContent = '';
      return;
    }
    this._els.notice.hidden = false;
    this._els.notice.className = `lut-notice ${n.kind}`.trim();
    this._els.notice.textContent = n.text;
  }

  _paintConfirm() {
    const c = this._confirm;
    if (!c) {
      this._els.confirm.hidden = true;
      return;
    }
    this._els.confirm.hidden = false;
    if (c.mode === 'delete') {
      this._els.confirmText.textContent = `确认删除本地包「${c.name}」？删除后需重新导入。`;
      this._els.confirmYes.textContent = '确认删除';
    } else {
      this._els.confirmText.textContent = `本机已有同名包「${c.name}」，要用新文件覆盖吗？`;
      this._els.confirmYes.textContent = '覆盖';
    }
  }

  _cancelConfirm() {
    this._confirm = null;
    this._paintConfirm();
  }

  async _confirmYes() {
    const c = this._confirm;
    this._confirm = null;
    this._paintConfirm();
    if (!c) return;
    if (c.mode === 'delete') {
      logInfo('local-packs', '确认删除本地包', c.name);
      const ok = removeLocalPack(c.id);
      if (!ok) {
        this._setNotice('bad', '删除失败：只能删除本机导入的包');
        logError('local-packs', '删除失败', c.name);
        return;
      }
      await loadAllPacks();
      this._setNotice('ok', `已删除本地包「${c.name}」`);
      logInfo('local-packs', '删除成功', c.name);
      toast('已删除本地包', 'ok');
      return;
    }
    if (c.mode === 'overwrite') {
      logInfo('local-packs', '确认覆盖本地包', c.name);
      await this._doImport(c.name, c.bytes, true);
    }
  }

  async _import() {
    if (this._busy) return;
    logInfo('local-packs', '点击导入 .bin');
    this._setBusy(true);
    this._setNotice('', '');
    try {
      const picked = await pickBin();
      if (!picked) {
        logInfo('local-packs', '导入已取消');
        return;
      }
      logInfo('local-packs', '选择文件', `${picked.name} · ${picked.bytes.length} B`);
      await this._doImport(picked.name, picked.bytes, false);
    } catch (e) {
      this._setNotice('bad', `选择文件失败：${errText(e)}`);
      logError('local-packs', '选择文件失败', errText(e));
    } finally {
      this._setBusy(false);
    }
  }

  async _doImport(fileName, bytes, overwrite) {
    this._setBusy(true);
    try {
      const res = await importPackBytes(fileName, bytes, { overwrite });
      const text = `${overwrite ? '已覆盖' : '已导入'}「${res.pack ? res.pack.name : fileName}」：${res.data.count} 个 Look（v${res.data.version}）`;
      this._setNotice('ok', text);
      logInfo('local-packs', overwrite ? '覆盖导入成功' : '导入成功', `${res.pack ? res.pack.name : fileName} · ${res.data.count} Look · v${res.data.version}`);
      toast('导入成功', 'ok');
    } catch (e) {
      if (e && e.code === 'exists') {
        this._confirm = { mode: 'overwrite', name: e.stem, bytes };
        this._paintConfirm();
        this._setNotice('warn', `本机已存在同名包「${e.stem}」，请确认是否覆盖。`);
        logWarn('local-packs', '同名包等待覆盖确认', e.stem);
      } else {
        this._setNotice('bad', `导入失败：${errText(e)}`);
        logError('local-packs', '导入失败', `${fileName} · ${errText(e)}`);
      }
    } finally {
      this._setBusy(false);
    }
  }

  _onListClick(ev) {
    const target = ev.target.closest('[data-action]');
    if (!target) return;
    const action = target.getAttribute('data-action');
    const id = target.getAttribute('data-id');
    if (action === 'select') {
      logInfo('local-packs', '选择滤镜包', id);
      if (!this._busy) store.selectPack(id);
      return;
    }
    if (action === 'look') {
      const slot = Number(target.getAttribute('data-slot')) || 1;
      logInfo('local-packs', '选择 Look', `${id} · slot ${slot}`);
      if (!this._busy) store.selectLook(id, slot);
      return;
    }
    if (action === 'delete') {
      const pack = (store.packs || []).find((p) => p.id === id);
      if (!pack) return;
      logInfo('local-packs', '点击删除（待确认）', pack.name);
      this._confirm = { mode: 'delete', id, name: pack.name };
      this._paintConfirm();
    }
  }

  _render() {
    const packs = store.packs || [];
    if (!packs.length) {
      this._els.list.innerHTML = '<p class="lut-empty">还没有可用的滤镜包</p>';
      this._paintNotice();
      this._paintConfirm();
      return;
    }

    const html = packs.map((p) => {
      const active = p.id === store.selectedPackId;
      const badges = [];
      badges.push(`<span class="lut-badge">${p.source === 'builtin' ? '内置' : '本机'}</span>`);
      if (p.valid) {
        badges.push(`<span class="lut-badge">${p.count} Look</span>`);
        if (p.version) badges.push(`<span class="lut-badge">v${p.version}</span>`);
      } else {
        badges.push('<span class="lut-badge danger">校验失败</span>');
      }
      if (active) badges.push('<span class="lut-badge accent">预览中</span>');

      let looksHtml = '';
      if (active && p.valid && p.entries.length) {
        looksHtml = `<div class="lut-look-grid">${p.entries.map((e) => {
          const on = e.slot === Number(store.selectedLookSlot);
          return `<button type="button" class="lut-look-chip${on ? ' is-on' : ''}" data-action="look" data-id="${esc(p.id)}" data-slot="${e.slot}">
            <span class="lut-look-slot">${e.slot}</span>
            <span class="lut-look-text"><b>${esc(e.name)}</b><small>${esc(e.code || e.id || '')}${e.hasGrid ? ' · 网格' : ''}</small></span>
          </button>`;
        }).join('')}</div>`;
      }

      return `
        <div class="lut-pack${active ? ' is-active' : ''}">
          <div class="lut-pack-row">
            <button type="button" class="lut-pack-main" data-action="select" data-id="${esc(p.id)}">
              <span class="lut-pack-name">${esc(p.name)}</span>
              <span class="lut-pack-meta">${badges.join('')}${p.size ? `<span class="lut-size">${fmtSize(p.size)}</span>` : ''}</span>
              ${p.valid ? '' : `<span class="lut-pack-err">${esc(p.error || '不是有效的 ZVLOOK01 包')}</span>`}
            </button>
            ${p.source === 'local' ? `<button type="button" class="lut-btn ghost small" data-action="delete" data-id="${esc(p.id)}">删除</button>` : ''}
          </div>
          ${looksHtml}
        </div>
      `;
    }).join('');

    this._els.list.innerHTML = html;
    this._paintNotice();
    this._paintConfirm();
  }
}

if (!customElements.get('lut-local-packs')) {
  customElements.define('lut-local-packs', LutLocalPacks);
}