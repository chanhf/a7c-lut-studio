// <lut-settings> 设置：在线滤镜库地址 / 相机 LUT 服务(7790) / DLNA 传图(64321)
import { LutConfig } from '../config.js';
import { store } from '../core/store.js';
import { resolveLibraryUrls, fetchLibraryIndex } from '../core/library.js';
import { cameraApi, cameraErrorText } from '../core/camera_api.js';
import { getTransferConfig, saveTransferConfig, testTransferConnection } from '../core/dlna.js';
import { hasUiOverlayBridge, pickUiZip, clearUiOverlay, uiOverlayStatus } from '../core/bridge.js';
import { logInfo, logError } from '../core/logger.js';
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
    this._busy = { lib: false, cam: false, dlna: false, ui: false };
    this._clearArmed = false;
    this._clearTimer = null;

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

        <section class="lut-card">
          <header class="lut-card-head">
            <div>
              <h2 class="lut-card-title">界面修改包（免安卓环境）</h2>
              <p class="lut-card-sub">改 HTML/CSS/JS 后压成 zip 导入，无需重新打包 APK；可随时清除恢复内置界面</p>
            </div>
          </header>
          <p class="lut-hint" data-role="uiStatus">正在检查界面覆盖…</p>
          <div class="lut-row lut-row-wrap">
            <button type="button" class="lut-btn teal small" data-role="uiImport">导入 UI 修改包 (.zip)</button>
            <button type="button" class="lut-btn small" data-role="uiClear">清除界面覆盖</button>
          </div>
          <div class="lut-notice" data-role="uiNotice" hidden></div>
          <p class="lut-hint">zip 根目录需有 index.html（把 www 里的文件直接压缩）；解压后自动写入 App 外部界面目录并重载。</p>
        </section>

        <section class="lut-card lut-about">
          <p class="lut-hint"><b>${esc(LutConfig.appName)} v${esc(LutConfig.version)} · 作者：Evan</b></p>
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
          <p class="lut-thanks-text">上游开源致谢：edwardvon（a7c_custom_lut / a7c_lut_studio）、kalicyh（ImagingEdge-Next）、Zephyr73（SonyCompanion）、nolan2628（ZVE10-Plugin）及所有上游作者。</p>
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
      uiStatus: this.querySelector('[data-role="uiStatus"]'),
      uiImport: this.querySelector('[data-role="uiImport"]'),
      uiClear: this.querySelector('[data-role="uiClear"]'),
      uiNotice: this.querySelector('[data-role="uiNotice"]'),
    };

    this._fillFromStore();
    this._fillUiStatus();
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
    this._els.uiImport.addEventListener('click', () => this._importUi());
    this._els.uiClear.addEventListener('click', () => this._clearUi());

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

  _fillUiStatus() {
    const st = uiOverlayStatus();
    if (!this._els.uiStatus) return;
    if (st.files > 0) {
      const kb = Math.max(1, Math.round(st.bytes / 1024));
      this._els.uiStatus.textContent = `当前使用外部界面覆盖：${st.files} 个文件 · ${kb} KB；点「清除界面覆盖」可恢复 APK 内置界面。`;
    } else {
      this._els.uiStatus.textContent = hasUiOverlayBridge()
        ? '当前使用 APK 内置界面；导入 zip 修改包后自动重载生效。'
        : '当前为桌面预览模式（无 Android 桥）；直接修改 www 文件后刷新页面即可预览。';
    }
  }

  async _importUi() {
    if (this._busy.ui) return;
    if (!hasUiOverlayBridge()) {
      this._setNotice(this._els.uiNotice, 'bad', '需在 Android App 内导入；桌面浏览器可直接改文件刷新预览');
      return;
    }
    this._busy.ui = true;
    this._els.uiImport.disabled = true;
    this._setNotice(this._els.uiNotice, '', '');
    logInfo('settings', '选择 UI 修改包');
    try {
      const r = await pickUiZip();
      if (!r) {
        logInfo('settings', '取消导入 UI 修改包');
        return;
      }
      if (!r.ok) {
        this._setNotice(this._els.uiNotice, 'bad', `导入失败：${r.error || '未知错误'}`);
        logError('settings', '导入 UI 修改包失败', r.error || '未知错误');
        return;
      }
      this._setNotice(this._els.uiNotice, 'ok', `已导入 ${r.count} 个文件，正在重载界面…`);
      logInfo('settings', '导入 UI 修改包成功', `${r.count} 个文件`);
      toast('界面已更新，正在重载…', 'ok');
      setTimeout(() => { try { location.reload(); } catch (_) {} }, 700);
    } catch (e) {
      this._setNotice(this._els.uiNotice, 'bad', `导入失败：${errText(e)}`);
      logError('settings', '导入 UI 修改包异常', errText(e));
    } finally {
      this._busy.ui = false;
      if (this._els.uiImport) this._els.uiImport.disabled = false;
    }
  }

  async _clearUi() {
    if (this._busy.ui) return;
    if (!hasUiOverlayBridge()) {
      this._setNotice(this._els.uiNotice, 'bad', '当前环境没有外部界面覆盖可清除');
      return;
    }
    if (!this._clearArmed) {
      this._clearArmed = true;
      this._els.uiClear.textContent = '再点一次确认清除';
      clearTimeout(this._clearTimer);
      this._clearTimer = setTimeout(() => {
        this._clearArmed = false;
        if (this._els.uiClear) this._els.uiClear.textContent = '清除界面覆盖';
      }, 3000);
      return;
    }
    this._clearArmed = false;
    clearTimeout(this._clearTimer);
    this._els.uiClear.textContent = '清除界面覆盖';
    this._busy.ui = true;
    this._els.uiClear.disabled = true;
    this._setNotice(this._els.uiNotice, '', '');
    try {
      const r = await clearUiOverlay();
      if (!r.ok) {
        this._setNotice(this._els.uiNotice, 'bad', `清除失败：${r.error || '未知错误'}`);
        logError('settings', '清除界面覆盖失败', r.error || '未知错误');
        return;
      }
      this._setNotice(this._els.uiNotice, 'ok', '已清除外部界面覆盖，正在重载…');
      logInfo('settings', '清除界面覆盖成功');
      setTimeout(() => { try { location.reload(); } catch (_) {} }, 500);
    } finally {
      this._busy.ui = false;
      if (this._els.uiClear) this._els.uiClear.disabled = false;
    }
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
}

if (!customElements.get('lut-settings')) {
  customElements.define('lut-settings', LutSettings);
}