// <lut-library> 在线滤镜库：按设置里的滤镜库地址拉取 index.json，下载并导入 .bin
import { store } from '../core/store.js';
import { fetchLibraryIndex, downloadLibraryPack } from '../core/library.js';
import { importPackBytes } from '../core/packs.js';
import { logInfo, logWarn, logError } from '../core/logger.js';
import { esc, fmtSize, toast, errText } from './ui.js';

export class LutLibrary extends HTMLElement {
  connectedCallback() {
    if (this._inited) return;
    this._inited = true;

    this._downloading = new Set();
    this._notice = null;
    this._confirm = null;
    this._lastUrl = store.libraryUrl;

    this.innerHTML = `
      <section class="lut-card">
        <header class="lut-card-head">
          <div>
            <h2 class="lut-card-title">在线滤镜库</h2>
            <p class="lut-card-sub" data-role="sub"></p>
          </div>
          <button type="button" class="lut-btn small" data-role="load">加载</button>
        </header>
        <div class="lut-notice" data-role="notice" hidden></div>
        <div class="lut-inline-confirm" data-role="confirm" hidden>
          <span data-role="confirmText"></span>
          <div class="actions">
            <button type="button" class="lut-btn danger small" data-role="confirmYes">覆盖</button>
            <button type="button" class="lut-btn small" data-role="confirmNo">取消</button>
          </div>
        </div>
        <div class="lut-lib-list" data-role="list"></div>
      </section>
    `;

    this._els = {
      sub: this.querySelector('[data-role="sub"]'),
      loadBtn: this.querySelector('[data-role="load"]'),
      notice: this.querySelector('[data-role="notice"]'),
      confirm: this.querySelector('[data-role="confirm"]'),
      confirmText: this.querySelector('[data-role="confirmText"]'),
      confirmYes: this.querySelector('[data-role="confirmYes"]'),
      confirmNo: this.querySelector('[data-role="confirmNo"]'),
      list: this.querySelector('[data-role="list"]'),
    };

    this._els.loadBtn.addEventListener('click', () => this._load());
    this._els.confirmYes.addEventListener('click', () => this._confirmYes());
    this._els.confirmNo.addEventListener('click', () => {
      this._confirm = null;
      this._paintConfirm();
    });
    this._els.list.addEventListener('click', (ev) => this._onListClick(ev));

    this._unsub = store.subscribe((_s, detail) => {
      if (detail && detail.libraryUrl && detail.libraryUrl !== this._lastUrl) {
        this._lastUrl = detail.libraryUrl;
        this._reset();
        if (!this.hasAttribute('no-auto')) this._load();
      }
      if (detail && detail.library) this._render();
      if (detail && detail.packs) this._paintList();
    });

    this._render();
    logInfo('library', '组件初始化', `url=${store.libraryUrl || '-'} · auto=${!this.hasAttribute('no-auto')}`);
    if (!this.hasAttribute('no-auto') && !store.library.loaded && store.libraryUrl) {
      this._load();
    }
  }

  disconnectedCallback() {
    if (this._unsub) this._unsub();
  }

  _reset() {
    this._notice = null;
    this._confirm = null;
    store.update({
      library: { loading: false, loaded: false, title: '', packs: [], error: '', indexUrl: '' },
    }, { silent: true });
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
    this._els.confirmText.textContent = `本机已有同名包「${c.pack.name}」，要用在线版本覆盖吗？`;
  }

  async _confirmYes() {
    const c = this._confirm;
    this._confirm = null;
    this._paintConfirm();
    if (!c) return;
    await this._importDownloaded(c.pack, c.bytes, true);
  }

  async _load() {
    const lib = store.library;
    if (lib.loading) return;
    this._notice = null;
    this._confirm = null;
    logInfo('library', '加载滤镜库', store.libraryUrl || '(空地址)');
    store.update({
      library: { loading: true, loaded: false, title: '', packs: [], error: '', indexUrl: '' },
    }, { silent: true });
    try {
      const idx = await fetchLibraryIndex(store.libraryUrl);
      store.update({
        library: {
          loading: false, loaded: true, title: idx.title, description: idx.description,
          packs: idx.packs, error: '', indexUrl: idx.indexUrl,
        },
      }, { silent: true });
      logInfo('library', '滤镜库加载成功', `${idx.title} · ${idx.packs.length} 个包 · ${idx.indexUrl}`);
      if (!this.hasAttribute('no-auto') && !idx.packs.length) {
        this._setNotice('warn', '滤镜库里还没有包');
      }
    } catch (e) {
      store.update({
        library: {
          loading: false, loaded: false, title: '', packs: [], error: errText(e), indexUrl: '',
        },
      }, { silent: true });
      logError('library', '滤镜库加载失败', `${store.libraryUrl} · ${errText(e)}`);
    }
  }

  async _onListClick(ev) {
    const btn = ev.target.closest('[data-action="download"]');
    if (!btn) return;
    const idx = Number(btn.getAttribute('data-idx'));
    const pack = (store.library.packs || [])[idx];
    if (!pack) return;
    if (this._downloading.has(pack.name)) return;
    this._downloading.add(pack.name);
    logInfo('library', '下载在线包', `${pack.title} (${pack.name})`);
    this._setNotice('', '');
    this._paintList();
    try {
      const bytes = await downloadLibraryPack(pack);
      this._downloading.delete(pack.name);
      this._paintList();
      logInfo('library', '下载成功', `${pack.name} · ${bytes.length} B`);
      await this._importDownloaded(pack, bytes, false);
    } catch (e) {
      this._downloading.delete(pack.name);
      this._paintList();
      this._setNotice('bad', `下载「${pack.title}」失败：${errText(e)}`);
      logError('library', '下载失败', `${pack.name} · ${errText(e)}`);
    }
  }

  async _importDownloaded(pack, bytes, overwrite) {
    try {
      const res = await importPackBytes(`${pack.name}.bin`, bytes, { overwrite });
      const text = `${overwrite ? '已覆盖' : '已导入'}「${pack.title}」到本地滤镜包（${res.data.count} 个 Look）`;
      this._setNotice('ok', text);
      logInfo('library', overwrite ? '覆盖导入成功' : '导入成功', `${pack.name} · ${res.data.count} Look`);
      toast('已导入本地滤镜包', 'ok');
      this._paintList();
    } catch (e) {
      if (e && e.code === 'exists') {
        this._confirm = { pack, bytes };
        this._paintConfirm();
        this._setNotice('warn', `本机已存在同名包「${e.stem}」，请确认是否覆盖。`);
        logWarn('library', '同名包等待覆盖确认', e.stem);
      } else {
        this._setNotice('bad', `导入「${pack.title}」失败：${errText(e)}`);
        logError('library', '导入失败', `${pack.name} · ${errText(e)}`);
      }
    }
  }

  _paintList() {
    const lib = store.library || {};
    const list = this._els.list;
    if (lib.loading) {
      list.innerHTML = '<p class="lut-empty">正在加载滤镜库…</p>';
      return;
    }
    if (lib.error) {
      list.innerHTML = `<div class="lut-notice bad">加载失败：${esc(lib.error)}</div>
        <p class="lut-hint">地址：<span class="lut-mono">${esc(store.libraryUrl)}</span></p>`;
      return;
    }
    if (!lib.loaded) {
      list.innerHTML = '<p class="lut-empty">点「加载」从滤镜库地址拉取列表。</p>';
      return;
    }
    const packs = lib.packs || [];
    if (!packs.length) {
      list.innerHTML = '<p class="lut-empty">这个滤镜库还没有上传任何包</p>';
      return;
    }

    const head = `${lib.description ? `<p class="lut-hint">${esc(lib.description)}</p>` : ''}`;
    const items = packs.map((p, idx) => {
      const busy = this._downloading.has(p.name);
      const local = (store.packs || []).find((x) => x.source === 'local' && x.name === p.name);
      const tags = (p.tags || []).map((t) => `<span class="lut-badge">${esc(t)}</span>`).join('');
      const metaParts = [];
      if (p.author) metaParts.push(`作者 ${p.author}`);
      if (p.size) metaParts.push(fmtSize(p.size));
      if (p.sha256) metaParts.push(`sha256 ${p.sha256.slice(0, 8)}…`);
      return `
        <div class="lut-lib-item">
          <div class="lut-lib-info">
            <div class="lut-lib-title">${esc(p.title)}${local ? ' <span class="lut-badge ok">已在本机</span>' : ''}</div>
            ${p.description ? `<p class="lut-lib-desc">${esc(p.description)}</p>` : ''}
            <div class="lut-lib-meta">
              <span class="lut-badge">${esc(p.name)}</span>${tags}
              ${metaParts.length ? `<span class="lut-size">${esc(metaParts.join(' · '))}</span>` : ''}
            </div>
          </div>
          <button type="button" class="lut-btn ${local ? '' : 'primary'} small" data-action="download" data-idx="${idx}" ${busy ? 'disabled' : ''}>
            ${busy ? '下载中…' : (local ? '重新下载' : '下载')}
          </button>
        </div>
      `;
    }).join('');
    list.innerHTML = head + items;
  }

  _render() {
    this._els.sub.textContent = store.libraryUrl || '未设置滤镜库地址';
    this._paintNotice();
    this._paintConfirm();
    this._paintList();
  }
}

if (!customElements.get('lut-library')) {
  customElements.define('lut-library', LutLibrary);
}