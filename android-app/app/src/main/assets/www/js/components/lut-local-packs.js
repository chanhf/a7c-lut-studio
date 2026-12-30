// <lut-local-packs> 本地滤镜包：内置示例 + 本机导入 .bin + 包内 Look 排序/删除（带确认）
import { store } from '../core/store.js';
import { loadAllPacks, importPackBytes, removeLocalPack, moveLookOrder, removeLookFromPack, getPackStem } from '../core/packs.js';
import { pickBin } from '../core/bridge.js';
import { logInfo, logWarn, logError } from '../core/logger.js';
import { esc, fmtSize, toast, errText } from './ui.js';

export class LutLocalPacks extends HTMLElement {
  connectedCallback() {
    if (this._inited) return;
    this._inited = true;

    this._busy = false;
    this._managing = false;
    this._collapsedPackId = null;
    this._notice = null; // {kind, text}
    this._confirm = null; // {mode:'delete'|'overwrite', id?, name?, bytes?}

    this.innerHTML = `
      <section class="lut-card">
        <header class="lut-card-head">
          <div>
            <h2 class="lut-card-title">本地滤镜包</h2>
            <p class="lut-card-sub">点包切换预览；预览删除整包，管理可调整顺序或删除单条曲线</p>
          </div>
          <div class="lut-head-actions">
            <button type="button" class="lut-btn ghost small" data-role="manage">管理</button>
            <button type="button" class="lut-btn primary small" data-role="import">导入 .bin</button>
          </div>
        </header>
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
        <div class="lut-pack-list" data-role="list"></div>
      </section>
    `;

    this._els = {
      manageBtn: this.querySelector('[data-role="manage"]'),
      importBtn: this.querySelector('[data-role="import"]'),
      notice: this.querySelector('[data-role="notice"]'),
      confirm: this.querySelector('[data-role="confirm"]'),
      confirmTitle: this.querySelector('[data-role="confirmTitle"]'),
      confirmText: this.querySelector('[data-role="confirmText"]'),
      confirmYes: this.querySelector('[data-role="confirmYes"]'),
      confirmNo: this.querySelector('[data-role="confirmNo"]'),
      list: this.querySelector('[data-role="list"]'),
    };

    this._els.manageBtn.addEventListener('click', () => {
      this._managing = !this._managing;
      if (this._managing) this._collapsedPackId = null;
      this._confirm = null;
      this._paintConfirm();
      this._paintManageBtn();
      logInfo('local-packs', this._managing ? '进入管理' : '退出管理');
      this._render();
    });
    this._els.importBtn.addEventListener('click', () => this._import());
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
    this._els.list.addEventListener('click', (ev) => this._onListClick(ev));

    this._unsub = store.subscribe((_s, detail) => {
      const keys = Object.keys(detail || {});
      if (keys.includes('selectedPackId') && this._collapsedPackId && this._collapsedPackId !== store.selectedPackId) {
        this._collapsedPackId = null;
      }
      if (keys.some((k) => ['packs', 'selectedPackId', 'selectedLookSlot'].includes(k))) {
        this._render();
      }
    });
    this._render();
    logInfo('local-packs', '组件初始化', `packs=${(store.packs || []).length}`);
  }

  disconnectedCallback() {
    if (this._unsub) this._unsub();
    if (this._onConfirmKey) document.removeEventListener('keydown', this._onConfirmKey, true);
  }

  _paintManageBtn() {
    if (!this._els || !this._els.manageBtn) return;
    this._els.manageBtn.textContent = this._managing ? '完成' : '管理';
    this._els.manageBtn.classList.toggle('primary', this._managing);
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
    const opening = this._els.confirm.hidden;
    this._els.confirm.hidden = false;
    if (c.mode === 'delete') {
      this._els.confirmTitle.textContent = '删除本地滤镜包';
      this._els.confirmText.textContent = `再次确认删除本地包「${c.name}」？删除后需重新导入。`;
      this._els.confirmYes.textContent = '确认删除';
    } else if (c.mode === 'deleteLook') {
      this._els.confirmTitle.textContent = '删除曲线';
      this._els.confirmText.textContent = `再次确认删除「${c.packName}」里的曲线「${c.lookName}」（第 ${c.slot} 条）？删除后本机保存。`;
      this._els.confirmYes.textContent = '确认删除';
    } else {
      this._els.confirmTitle.textContent = '覆盖本地滤镜包';
      this._els.confirmText.textContent = `本机已有同名包「${c.name}」，要用新文件覆盖吗？`;
      this._els.confirmYes.textContent = '覆盖';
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
    if (c.mode === 'deleteLook') {
      logInfo('local-packs', '确认删除包内曲线', `${c.name} · slot ${c.slot} · ${c.lookName}`);
      this._setBusy(true);
      try {
        const res = await removeLookFromPack(c.id, c.slot);
        if (!res || !res.pack) {
          this._setNotice('bad', '删除曲线失败：找不到该本地滤镜包');
          logError('local-packs', '删除曲线失败', `${c.name} · slot ${c.slot}`);
          return;
        }
        const removedName = (res.removed && res.removed.name) || c.lookName;
        this._setNotice('ok', `已删除「${res.pack.name}」里的曲线「${removedName}」（本机保存，剩余 ${res.pack.count} 条；相机内包请在相机 LUT 管理里单独删除）`);
        logInfo('local-packs', '删除曲线成功', `${res.pack.name} · slot ${c.slot} · ${removedName} · 剩余 ${res.pack.count}`);
        toast('已删除该曲线', 'ok');
      } catch (e) {
        this._setNotice('bad', `删除曲线失败：${errText(e)}`);
        logError('local-packs', '删除曲线失败', `${c.name} · slot ${c.slot} · ${errText(e)}`);
      } finally {
        this._setBusy(false);
      }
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
      if (this._managing || this._busy) return;
      if (id === store.selectedPackId) {
        const collapsing = this._collapsedPackId !== id;
        this._collapsedPackId = collapsing ? id : null;
        logInfo('local-packs', collapsing ? '收起滤镜包' : '展开滤镜包', id);
        this._render();
        return;
      }
      logInfo('local-packs', '选择滤镜包', id);
      this._collapsedPackId = null;
      store.selectPack(id);
      return;
    }
    if (action === 'collapse') {
      if (this._managing) this._managing = false;
      this._collapsedPackId = id;
      this._paintManageBtn();
      logInfo('local-packs', '点击关闭收起滤镜包', id);
      this._render();
      return;
    }
    if (action === 'managePack') {
      this._managing = !this._managing;
      if (this._managing) this._collapsedPackId = null;
      this._confirm = null;
      this._paintConfirm();
      this._paintManageBtn();
      logInfo('local-packs', this._managing ? '进入预览包管理' : '退出预览包管理', id);
      this._render();
      return;
    }
    if (action === 'lookUp' || action === 'lookDown') {
      if (!this._managing) return;
      const slot = Number(target.getAttribute('data-slot')) || 0;
      this._moveLook(id, slot, action === 'lookUp' ? -1 : 1);
      return;
    }
    if (action === 'look') {
      const slot = Number(target.getAttribute('data-slot')) || 1;
      logInfo('local-packs', '选择 Look', `${id} · slot ${slot}`);
      if (!this._busy) store.selectLook(id, slot);
      return;
    }
    if (action === 'deleteLook') {
      if (!this._managing) return;
      const slot = Number(target.getAttribute('data-slot')) || 0;
      const pack = (store.packs || []).find((p) => p.id === id);
      const look = pack && (pack.entries || []).find((e) => e.slot === slot);
      if (!pack || !look) return;
      if (pack.count <= 1) {
        this._setNotice('warn', '包内至少保留 1 条曲线，不能删除最后一条');
        return;
      }
      logInfo('local-packs', '点击删除曲线（待确认）', `${pack.name} · slot ${slot} · ${look.name}`);
      this._confirm = { mode: 'deleteLook', id, packName: pack.name, slot, lookName: look.name };
      this._paintConfirm();
      return;
    }
    if (action === 'delete') {
      const pack = (store.packs || []).find((p) => p.id === id);
      if (!pack) return;
      logInfo('local-packs', '点击删除整包（待确认）', pack.name);
      this._confirm = { mode: 'delete', id, name: pack.name };
      this._paintConfirm();
    }
  }

  async _moveLook(id, slot, delta) {
    if (this._busy || !slot) return;
    const pack = (store.packs || []).find((p) => p.id === id);
    if (!pack) return;
    this._setBusy(true);
    try {
      const next = await moveLookOrder(id, slot, delta);
      if (!next) {
        this._setNotice('warn', '无法继续移动：已到包内首位或末位');
        return;
      }
      const nowSlot = delta < 0 ? slot - 1 : slot + 1;
      const look = (next.entries || []).find((e) => e.slot === nowSlot);
      const text = `已调整「${next.name}」第 ${nowSlot} 位${look ? `：${look.name}` : ''}（本机保存；相机内包请在相机 LUT 管理里单独调整）`;
      this._setNotice('ok', text);
      logInfo('local-packs', '调整包内 Look 顺序', `${id} · slot ${slot} → ${nowSlot}${look ? ` · ${look.name}` : ''}`);
    } catch (e) {
      this._setNotice('bad', `调整顺序失败：${errText(e)}`);
      logError('local-packs', '调整包内 Look 顺序失败', `${id} · ${slot} · ${errText(e)}`);
    } finally {
      this._setBusy(false);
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
      const expanded = active && p.id !== this._collapsedPackId;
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
      if (p.valid && p.entries.length) {
        if (this._managing && active) {
          looksHtml = `
            <div class="lut-look-grid-head">
              <span>Look（${p.count}）· 管理中</span>
              <div class="lut-look-head-actions">
                <button type="button" class="lut-btn primary small" data-action="managePack" data-id="${esc(p.id)}">完成</button>
                <button type="button" class="lut-btn ghost small" data-action="collapse" data-id="${esc(p.id)}" aria-label="关闭并收起" title="关闭并收起">关闭 ✕</button>
              </div>
            </div>
            <div class="lut-look-manage-list">${p.entries.map((e) => {
              const on = e.slot === Number(store.selectedLookSlot);
              return `<div class="lut-look-manage-row${on ? ' is-on' : ''}">
                <button type="button" class="lut-look-chip${on ? ' is-on' : ''}" data-action="look" data-id="${esc(p.id)}" data-slot="${e.slot}">
                  <span class="lut-look-slot">${e.slot}</span>
                  <span class="lut-look-text"><b>${esc(e.name)}</b><small>${esc(e.code || e.id || '')}${e.hasGrid ? ' · 网格' : ''}</small></span>
                </button>
                <div class="lut-cam-ops">
                  <button type="button" class="lut-btn small lut-arrow-btn" data-action="lookUp" data-id="${esc(p.id)}" data-slot="${e.slot}" aria-label="上移" title="上移" ${e.slot === 1 ? 'disabled' : ''}>↑</button>
                  <button type="button" class="lut-btn small lut-arrow-btn" data-action="lookDown" data-id="${esc(p.id)}" data-slot="${e.slot}" aria-label="下移" title="下移" ${e.slot === p.count ? 'disabled' : ''}>↓</button>
                  <button type="button" class="lut-btn danger small" data-action="deleteLook" data-id="${esc(p.id)}" data-slot="${e.slot}" title="删除该曲线" ${p.count <= 1 ? 'disabled' : ''}>删除</button>
                </div>
              </div>`;
            }).join('')}</div>`;
        } else if (!this._managing && expanded) {
          looksHtml = `
            <div class="lut-look-grid-head">
              <span>Look（${p.count}）</span>
              <div class="lut-look-head-actions">
                <button type="button" class="lut-btn primary small" data-action="managePack" data-id="${esc(p.id)}">管理</button>
                <button type="button" class="lut-btn ghost small" data-action="collapse" data-id="${esc(p.id)}" aria-label="关闭并收起" title="关闭并收起">关闭 ✕</button>
              </div>
            </div>
            <div class="lut-look-grid">${p.entries.map((e) => {
              const on = e.slot === Number(store.selectedLookSlot);
              return `<button type="button" class="lut-look-chip${on ? ' is-on' : ''}" data-action="look" data-id="${esc(p.id)}" data-slot="${e.slot}">
                <span class="lut-look-slot">${e.slot}</span>
                <span class="lut-look-text"><b>${esc(e.name)}</b><small>${esc(e.code || e.id || '')}${e.hasGrid ? ' · 网格' : ''}</small></span>
              </button>`;
            }).join('')}</div>`;
        }
      }

      return `
        <div class="lut-pack${active ? ' is-active' : ''}${active && !expanded ? ' is-collapsed' : ''}">
          <div class="lut-pack-row">
            <button type="button" class="lut-pack-main" data-action="select" data-id="${esc(p.id)}" title="${active ? (expanded ? '点击收起' : '点击展开') : '点击展开'}" aria-expanded="${expanded ? 'true' : 'false'}">
              <span class="lut-pack-name">${esc(p.name)}</span>
              <span class="lut-pack-meta">${badges.join('')}${p.size ? `<span class="lut-size">${fmtSize(p.size)}</span>` : ''}</span>
              ${p.valid ? '' : `<span class="lut-pack-err">${esc(p.error || '不是有效的 ZVLOOK01 包')}</span>`}
            </button>
            ${!this._managing && p.source === 'local' ? `<button type="button" class="lut-btn ghost small" data-action="delete" data-id="${esc(p.id)}" title="删除整个本地包">删除</button>` : ''}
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