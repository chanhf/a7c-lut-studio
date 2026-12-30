// <lut-settings> 设置：在线滤镜库地址 / 相机 LUT 服务(7790) / DLNA 传图(64321)
import { LutConfig } from '../config.js';
import { store } from '../core/store.js';
import { resolveLibraryUrls, fetchLibraryIndex } from '../core/library.js';
import { cameraApi, cameraErrorText } from '../core/camera_api.js';
import { getTransferConfig, saveTransferConfig, testTransferConnection } from '../core/dlna.js';
import { logInfo, logError } from '../core/logger.js';
import { fetchLatestRelease, compareVersions, openExternal } from '../core/update.js';
import { esc, toast, errText } from './ui.js';

function parsePort(raw, fallback) {
  const n = Number(String(raw || '').trim());
  if (!Number.isInteger(n) || n < 1 || n > 65535) return fallback;
  return n;
}

export class LutSettings extends HTMLElement {
  connectedCallback() {
    if (this._inited) return;
    this._inited = true;
    this._testing = false;
    this._busy = { lib: false, cam: false, dlna: false, update: false };

    this.innerHTML = `
      <div class="lut-settings-stack">
        <section class="lut-card lut-card-accent">
          <header class="lut-card-head">
            <div>
              <h2 class="lut-card-title">在线滤镜库</h2>
              <p class="lut-card-sub">支持 index.json 直链、Cloudflare Pages 根地址、GitHub 仓库或 tree 链接</p>
            </div>
          </header>
          <label class="lut-field">
            <span>滤镜库地址</span>
            <input class="lut-input" type="url" data-role="url" autocomplete="off" spellcheck="false" placeholder="https://example.com/index.json">
          </label>
          <div class="lut-row lut-row-wrap">
            <button type="button" class="lut-btn primary small" data-role="save">保存地址</button>
            <button type="button" class="lut-btn small" data-role="test">测试地址</button>
            <button type="button" class="lut-btn ghost small" data-role="reset">恢复默认</button>
          </div>
          <div class="lut-notice" data-role="notice" hidden></div>
          <p class="lut-hint">默认地址：<span class="lut-mono" data-role="default"></span></p>
        </section>

        <section class="lut-card">
          <header class="lut-card-head">
            <div>
              <h2 class="lut-card-title">相机 LUT 管理（7790）</h2>
              <p class="lut-card-sub">相机端打开「导图与LUT」Wi‑Fi 网页管理后填写；口令默认不验证，留空即可</p>
            </div>
          </header>
          <div class="lut-cam-form">
            <label class="lut-field">
              <span>相机 IP</span>
              <input class="lut-input" data-role="camIp" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="${esc(LutConfig.camera.defaultIp)}">
            </label>
            <label class="lut-field lut-field-narrow">
              <span>端口</span>
              <input class="lut-input" data-role="camPort" type="number" inputmode="numeric" min="1" max="65535">
            </label>
            <label class="lut-field grow">
              <span>口令（可选）</span>
              <input class="lut-input" data-role="camToken" type="password" autocomplete="off" placeholder="见 ZVC/CONFIG.TXT">
            </label>
          </div>
          <div class="lut-row lut-row-wrap">
            <button type="button" class="lut-btn teal small" data-role="camSave">保存</button>
            <button type="button" class="lut-btn small" data-role="camTest">测试连接</button>
          </div>
          <div class="lut-notice" data-role="camNotice" hidden></div>
        </section>

        <section class="lut-card">
          <header class="lut-card-head">
            <div>
              <h2 class="lut-card-title">相机传图（DLNA 64321）</h2>
              <p class="lut-card-sub">手机连接相机热点，相机进入「发送到智能手机 → 在智能手机上选择」</p>
            </div>
          </header>
          <div class="lut-cam-form">
            <label class="lut-field">
              <span>相机 IP</span>
              <input class="lut-input" data-role="dlIp" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="${esc((LutConfig.transfer || {}).defaultIp || '192.168.122.1')}">
            </label>
            <label class="lut-field lut-field-narrow">
              <span>端口</span>
              <input class="lut-input" data-role="dlPort" type="number" inputmode="numeric" min="1" max="65535">
            </label>
          </div>
          <div class="lut-row lut-row-wrap">
            <button type="button" class="lut-btn primary small" data-role="dlSave">保存</button>
            <button type="button" class="lut-btn small" data-role="dlTest">测试连接</button>
          </div>
          <div class="lut-notice" data-role="dlNotice" hidden></div>
          <p class="lut-hint">下载文件保存在手机「下载/A7CLUT」目录（Android 10 以下为 App 专属下载目录）。</p>
        </section>

        <section class="lut-card lut-about">
          <header class="lut-card-head">
            <div>
              <h2 class="lut-card-title">版本与更新</h2>
              <p class="lut-card-sub"><b>${esc(LutConfig.appName)} v${esc(LutConfig.version)} · 作者：Evan</b></p>
            </div>
            <div class="lut-head-actions">
              <button type="button" class="lut-btn primary small" data-role="checkUpdate">检查更新</button>
            </div>
          </header>
          <div class="lut-row lut-row-wrap">
            <span class="lut-badge" data-role="versionBadge">当前版本 v${esc(LutConfig.version)}</span>
            <span class="lut-hint lut-mono">${esc(LutConfig.update.repo)}</span>
          </div>
          <div class="lut-notice" data-role="updateNotice" hidden></div>
          <p class="lut-hint">点击「检查更新」对比 GitHub 最新发布版本与本机版本；如 GitHub 版本更新，会自动打开浏览器跳转到 APK 下载地址。</p>
          <p class="lut-hint">界面组件在 <span class="lut-mono">js/components/</span>，参数在 <span class="lut-mono">js/config.js</span> 与 <span class="lut-mono">css/tokens.css</span>；完整组件调用日志见下方。</p>
        </section>

        <section class="lut-card lut-thanks">
          <header class="lut-card-head">
            <div>
              <h2 class="lut-card-title">致谢</h2>
              <p class="lut-card-sub">感谢为 A7C 传图与 LUT 工具付出的人</p>
            </div>
          </header>
          <p class="lut-thanks-text">王总、郑星星儿、cmsang，以及 a7c 交流群开发者们，感谢他们夜以继日的开发和测试。</p>
        </section>
      </div>
    `;

    this._els = {
      url: this.querySelector('[data-role="url"]'),
      save: this.querySelector('[data-role="save"]'),
      test: this.querySelector('[data-role="test"]'),
      reset: this.querySelector('[data-role="reset"]'),
      notice: this.querySelector('[data-role="notice"]'),
      defaultText: this.querySelector('[data-role="default"]'),
      camIp: this.querySelector('[data-role="camIp"]'),
      camPort: this.querySelector('[data-role="camPort"]'),
      camToken: this.querySelector('[data-role="camToken"]'),
      camSave: this.querySelector('[data-role="camSave"]'),
      camTest: this.querySelector('[data-role="camTest"]'),
      camNotice: this.querySelector('[data-role="camNotice"]'),
      dlIp: this.querySelector('[data-role="dlIp"]'),
      dlPort: this.querySelector('[data-role="dlPort"]'),
      dlSave: this.querySelector('[data-role="dlSave"]'),
      dlTest: this.querySelector('[data-role="dlTest"]'),
      dlNotice: this.querySelector('[data-role="dlNotice"]'),
      checkUpdate: this.querySelector('[data-role="checkUpdate"]'),
      updateNotice: this.querySelector('[data-role="updateNotice"]'),
      versionBadge: this.querySelector('[data-role="versionBadge"]'),
    };

    this._fillFromStore();
    this._els.defaultText.textContent = LutConfig.defaultLibraryUrl;

    this._els.save.addEventListener('click', () => this._saveLibrary(this._els.url.value));
    this._els.test.addEventListener('click', () => this._testLibrary());
    this._els.reset.addEventListener('click', () => {
      this._els.url.value = LutConfig.defaultLibraryUrl;
      this._saveLibrary(LutConfig.defaultLibraryUrl, '已恢复默认滤镜库地址');
    });
    this._els.url.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') this._saveLibrary(this._els.url.value);
    });

    this._els.camSave.addEventListener('click', () => this._saveCamera(true));
    this._els.camTest.addEventListener('click', () => this._testCamera());
    this._els.camToken.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') this._testCamera();
    });
    this._els.dlSave.addEventListener('click', () => this._saveDlna(true));
    this._els.dlTest.addEventListener('click', () => this._testDlna());
    this._els.checkUpdate.addEventListener('click', () => this._checkUpdate());

    this._unsub = store.subscribe((_s, detail) => {
      if (detail && 'libraryUrl' in detail) this._els.url.value = store.libraryUrl || '';
      if (detail && 'camera' in detail) this._fillCamera();
    });
    logInfo('settings', '组件初始化', `libraryUrl=${store.libraryUrl || '-'} camera=${store.camera.ip}:${store.camera.port}`);
  }

  disconnectedCallback() {
    if (this._unsub) this._unsub();
  }

  _fillFromStore() {
    this._els.url.value = store.libraryUrl || '';
    this._fillCamera();
    const dl = getTransferConfig();
    this._els.dlIp.value = dl.ip;
    this._els.dlPort.value = String(dl.port);
  }

  _fillCamera() {
    this._els.camIp.value = store.camera.ip || LutConfig.camera.defaultIp;
    this._els.camPort.value = String(store.camera.port || LutConfig.camera.defaultPort);
    this._els.camToken.value = store.camera.token || '';
  }

  _setNotice(el, kind, text) {
    if (!el) return;
    if (!text) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.hidden = false;
    el.className = `lut-notice ${kind}`.trim();
    el.textContent = text;
  }

  // ---------------- 在线滤镜库 ----------------
  _saveLibrary(raw, okText) {
    const value = String(raw || '').trim();
    if (!value) {
      this._setNotice(this._els.notice, 'bad', '滤镜库地址不能为空');
      return;
    }
    let urls;
    try {
      urls = resolveLibraryUrls(value);
    } catch (e) {
      this._setNotice(this._els.notice, 'bad', `地址格式不正确：${errText(e)}`);
      return;
    }
    if (value === store.libraryUrl) {
      this._setNotice(this._els.notice, 'ok', `地址没有变化 · 将读取 ${urls[0]}`);
      logInfo('settings', '保存滤镜库地址（无变化）', value);
      return;
    }
    store.update({ libraryUrl: value });
    this._setNotice(this._els.notice, 'ok', `${okText || '已保存地址'} · 将读取 ${urls[0]}`);
    logInfo('settings', '保存滤镜库地址', `${value} → ${urls[0]}`);
    toast(okText || '已保存滤镜库地址', 'ok');
  }

  async _testLibrary() {
    if (this._busy.lib) return;
    const value = String(this._els.url.value || '').trim();
    if (!value) {
      this._setNotice(this._els.notice, 'bad', '请先填写滤镜库地址');
      return;
    }
    logInfo('settings', '测试滤镜库地址', value);
    this._busy.lib = true;
    this._els.test.disabled = true;
    this._els.test.textContent = '测试中…';
    this._setNotice(this._els.notice, '', '');
    try {
      const idx = await fetchLibraryIndex(value);
      this._setNotice(this._els.notice, 'ok', `可访问：「${idx.title}」，共 ${idx.packs.length} 个包 · 实际读取 ${idx.indexUrl}`);
      logInfo('settings', '测试地址成功', `${idx.title} · ${idx.packs.length} 个包 · ${idx.indexUrl}`);
    } catch (e) {
      this._setNotice(this._els.notice, 'bad', `无法读取：${errText(e)}`);
      logError('settings', '测试地址失败', `${value} · ${errText(e)}`);
    } finally {
      this._busy.lib = false;
      this._els.test.disabled = false;
      this._els.test.textContent = '测试地址';
    }
  }

  // ---------------- 相机 LUT 管理（7790） ----------------
  _saveCamera(showToast) {
    const ip = String(this._els.camIp.value || '').trim();
    const port = parsePort(this._els.camPort.value, 0);
    const token = String(this._els.camToken.value || '').trim();
    if (!ip) {
      this._setNotice(this._els.camNotice, 'bad', '相机 IP 不能为空');
      return null;
    }
    if (!port) {
      this._setNotice(this._els.camNotice, 'bad', '端口需为 1–65535 的整数');
      return null;
    }
    const next = { ip, port, token };
    const changed = ip !== store.camera.ip || port !== store.camera.port || token !== (store.camera.token || '');
    if (changed) {
      store.update({ camera: next });
      logInfo('settings', '保存相机 LUT 地址', `${ip}:${port}${token ? ' · 带口令' : ' · 免口令'}`);
      if (showToast) toast('已保存相机 LUT 设置', 'ok');
      this._setNotice(this._els.camNotice, 'ok', `已保存：http://${ip}:${port}${token ? '（带口令）' : '（不发送口令）'}`);
      document.dispatchEvent(new CustomEvent('a7clut:camera-config'));
    } else if (showToast) {
      this._setNotice(this._els.camNotice, 'ok', '设置没有变化');
    }
    return next;
  }

  async _testCamera() {
    if (this._busy.cam) return;
    const saved = this._saveCamera(false);
    if (!saved) return;
    this._busy.cam = true;
    this._els.camTest.disabled = true;
    this._els.camTest.textContent = '测试中…';
    this._setNotice(this._els.camNotice, '', '');
    logInfo('settings', '测试相机 LUT 服务', `http://${saved.ip}:${saved.port}`);
    try {
      const info = await cameraApi('GET', '/api/v1/info', { timeoutMs: 8000 });
      const ver = info && (info.version || info.fw || info.build) ? `，版本 ${info.version || info.fw || info.build}` : '';
      const active = info && info.active ? `，当前生效 ${info.active}` : '';
      this._setNotice(this._els.camNotice, 'ok', `可连接相机 LUT 服务（${saved.ip}:${saved.port}${ver}${active}）`);
      logInfo('settings', '测试相机 LUT 成功', `${saved.ip}:${saved.port}${ver}${active}`);
    } catch (e) {
      this._setNotice(this._els.camNotice, 'bad', `连接失败：${cameraErrorText(e)}`);
      logError('settings', '测试相机 LUT 失败', `${saved.ip}:${saved.port} · ${cameraErrorText(e)}`);
    } finally {
      this._busy.cam = false;
      this._els.camTest.disabled = false;
      this._els.camTest.textContent = '测试连接';
    }
  }

  // ---------------- DLNA 传图（64321） ----------------
  _saveDlna(showToast) {
    const ip = String(this._els.dlIp.value || '').trim();
    const port = parsePort(this._els.dlPort.value, 0);
    if (!ip) {
      this._setNotice(this._els.dlNotice, 'bad', '相机 IP 不能为空');
      return null;
    }
    if (!port) {
      this._setNotice(this._els.dlNotice, 'bad', '端口需为 1–65535 的整数');
      return null;
    }
    const cur = getTransferConfig();
    if (ip === cur.ip && port === cur.port) {
      if (showToast) this._setNotice(this._els.dlNotice, 'ok', '设置没有变化');
      return { ip, port };
    }
    const next = saveTransferConfig({ ip, port });
    this._setNotice(this._els.dlNotice, 'ok', `已保存：http://${next.ip}:${next.port}`);
    if (showToast) toast('已保存 DLNA 传图设置', 'ok');
    return next;
  }

  async _testDlna() {
    if (this._busy.dlna) return;
    const saved = this._saveDlna(false);
    if (!saved) return;
    this._busy.dlna = true;
    this._els.dlTest.disabled = true;
    this._els.dlTest.textContent = '测试中…';
    this._setNotice(this._els.dlNotice, '', '');
    try {
      const r = await testTransferConnection();
      this._setNotice(this._els.dlNotice, r.ok ? 'ok' : 'bad', r.message);
    } catch (e) {
      this._setNotice(this._els.dlNotice, 'bad', `连接失败：${errText(e)}`);
    } finally {
      this._busy.dlna = false;
      this._els.dlTest.disabled = false;
      this._els.dlTest.textContent = '测试连接';
    }
  }

  // ---------------- 版本检查（GitHub Release） ----------------
  async _checkUpdate() {
    if (this._busy.update) return;
    this._busy.update = true;
    this._els.checkUpdate.disabled = true;
    this._els.checkUpdate.textContent = '检查中…';
    this._setNotice(this._els.updateNotice, '', '');
    logInfo('settings', '检查更新', `local=v${LutConfig.version} · repo=${LutConfig.update.repo}`);
    try {
      const rel = await fetchLatestRelease();
      const cmp = compareVersions(rel.version, LutConfig.version);
      if (cmp > 0) {
        const url = rel.apkUrl || rel.htmlUrl || LutConfig.update.releasePageUrl;
        const opened = openExternal(url);
        const msg = opened
          ? `发现新版本 v${rel.version}（当前 v${LutConfig.version}），已打开浏览器前往下载：${url}`
          : `发现新版本 v${rel.version}（当前 v${LutConfig.version}），请手动打开下载：${url}`;
        this._setNotice(this._els.updateNotice, opened ? 'ok' : 'warn', msg);
        logInfo('settings', '发现新版本', `v${LutConfig.version} → v${rel.version} · ${url}${opened ? ' · 已调用浏览器' : ''}`);
      } else {
        const msg = `当前已是最新版本 v${LutConfig.version}（GitHub 最新 v${rel.version}）`;
        this._setNotice(this._els.updateNotice, 'ok', msg);
        logInfo('settings', '已是最新版本', msg);
      }
    } catch (e) {
      const msg = `检查更新失败：${errText(e)}`;
      this._setNotice(this._els.updateNotice, 'bad', msg);
      logError('settings', '检查更新失败', `${LutConfig.update.apiUrl} · ${errText(e)}`);
    } finally {
      this._busy.update = false;
      this._els.checkUpdate.disabled = false;
      this._els.checkUpdate.textContent = '检查更新';
    }
  }
}

if (!customElements.get('lut-settings')) {
  customElements.define('lut-settings', LutSettings);
}