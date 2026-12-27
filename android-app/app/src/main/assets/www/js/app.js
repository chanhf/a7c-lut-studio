// App 入口：注册组件、两页四宫格导航（传图 / LUT 管理）、右上角设置页、懒挂载二级组件
import { LutConfig } from './config.js';
import { store } from './core/store.js';
import { loadAllPacks } from './core/packs.js';
import { hasNativeBridge, pullPendingNfc } from './core/bridge.js';
import {
  logInfo, logError,
  installGlobalErrorLogging, installConsoleFacade,
} from './core/logger.js';

import './components/lut-preview.js';
import './components/lut-local-packs.js';
import './components/lut-library.js';
import './components/lut-camera.js';
import './components/lut-settings.js';
import './components/lut-debug-log.js';
import './components/lut-transfer-connect.js';
import './components/lut-transfer-gallery.js';
import './components/lut-transfer-queue.js';
import './components/lut-transfer-files.js';

installGlobalErrorLogging();
installConsoleFacade();

const verEl = document.getElementById('app-version');
if (verEl) verEl.textContent = `v${LutConfig.version}`;

// 二级页面映射：key → 所属一级页 / 标题 / 自定义元素标签
const VIEW_META = {
  'transfer-connect': { page: 'transfer', title: '连接相机', tag: 'lut-transfer-connect' },
  'transfer-gallery': { page: 'transfer', title: '相机相册', tag: 'lut-transfer-gallery' },
  'transfer-queue': { page: 'transfer', title: '下载任务', tag: 'lut-transfer-queue' },
  'transfer-files': { page: 'transfer', title: '已下载', tag: 'lut-transfer-files' },
  'preview': { page: 'lut', title: '滤镜预览', tag: 'lut-preview' },
  'local': { page: 'lut', title: '本地滤镜包', tag: 'lut-local-packs' },
  'library': { page: 'lut', title: '在线滤镜库', tag: 'lut-library', noAuto: true },
  'camera': { page: 'lut', title: '相机 LUT', tag: 'lut-camera' },
};

const VIEW_TAGS = new Set(Object.values(VIEW_META).map((m) => m.tag));
const mountedViews = new Map(); // key → element（保持挂载，切页不触发 disconnected）
let settingsMounted = false;
let nav = { page: 'transfer', sub: null };
let lastNonSettingsPage = 'transfer';

function normalizeNav(state) {
  const s = state && typeof state === 'object' ? state : {};
  let page = ['transfer', 'lut', 'settings'].includes(s.page) ? s.page : 'transfer';
  let sub = s.sub || null;
  if (page === 'settings') sub = null;
  if (sub) {
    const meta = VIEW_META[sub];
    if (!meta || meta.page !== page) sub = null;
  }
  return { page, sub };
}

function sameNav(a, b) {
  return !!a && !!b && a.page === b.page && (a.sub || null) === (b.sub || null);
}

function ensureView(key) {
  if (mountedViews.has(key)) return mountedViews.get(key);
  const meta = VIEW_META[key];
  if (!meta) return null;
  const host = document.querySelector(`[data-host="${meta.page}"]`);
  if (!host) return null;
  const el = document.createElement(meta.tag);
  el.dataset.view = key;
  if (meta.noAuto) el.setAttribute('no-auto', '');
  host.appendChild(el);
  mountedViews.set(key, el);
  logInfo('shell', '挂载二级组件', `${key} <${meta.tag}>`);
  return el;
}

function ensureSettings() {
  if (settingsMounted) return;
  const host = document.getElementById('settings-host');
  if (!host) return;
  settingsMounted = true;
  const settings = document.createElement('lut-settings');
  host.appendChild(settings);
  const debug = document.createElement('lut-debug-log');
  debug.classList.add('lut-debug-slot');
  host.appendChild(debug);
  logInfo('shell', '挂载设置页', '');
}

function applyNav(nextState, { push = false, replace = false, fromPop = false } = {}) {
  const next = normalizeNav(nextState);
  nav = next;
  if (next.page !== 'settings') lastNonSettingsPage = next.page;
  const shell = document.querySelector('.lut-shell');
  if (shell) shell.classList.toggle('is-settings', next.page === 'settings');

  // 顶部 tab / 设置按钮状态
  for (const tab of document.querySelectorAll('.lut-tab[data-tab]')) {
    const on = next.page !== 'settings' && tab.dataset.tab === next.page;
    tab.classList.toggle('on', on);
    tab.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  const gear = document.getElementById('btn-settings');
  if (gear) {
    gear.classList.toggle('is-active', next.page === 'settings');
    gear.setAttribute('aria-pressed', next.page === 'settings' ? 'true' : 'false');
  }

  // 一级页面切换
  for (const pageEl of document.querySelectorAll('.lut-main > .lut-page[data-page]')) {
    const key = pageEl.dataset.page;
    const show = key === next.page;
    pageEl.hidden = !show;
    if (!show) continue;
    if (key === 'settings') {
      ensureSettings();
      continue;
    }
    const grid = pageEl.querySelector(`[data-grid="${key}"]`);
    const body = pageEl.querySelector(`[data-body="${key}"]`);
    const sub = next.sub;
    if (grid) grid.hidden = !!sub;
    if (body) body.hidden = !sub;
    if (sub) {
      const meta = VIEW_META[sub];
      const subtitle = body ? body.querySelector('[data-subtitle]') : null;
      if (subtitle) subtitle.textContent = meta ? meta.title : '';
      ensureView(sub);
      const host = body ? body.querySelector('[data-host]') : null;
      if (host) {
        for (const child of host.children) {
          child.hidden = child.dataset.view !== sub;
        }
      }
      if (!fromPop) {
        try {
          document.dispatchEvent(new CustomEvent('a7clut:subpage-shown', { detail: { sub } }));
        } catch (_) {}
      }
    }
  }

  // 浏览器历史：让 Android 返回键先关二级页/设置页
  if (push) {
    try { history.pushState({ page: next.page, sub: next.sub }, ''); } catch (_) {}
  } else if (replace) {
    try { history.replaceState({ page: next.page, sub: next.sub }, ''); } catch (_) {}
  }
  if (!fromPop) {
    try { window.scrollTo(0, 0); } catch (_) {}
  }
  document.dispatchEvent(new CustomEvent('a7clut:navigation', { detail: { ...next } }));
}

function goBack() {
  const state = (() => {
    try { return history.state; } catch (_) { return null; }
  })();
  const canPop = !!(state && (state.sub || state.page === 'settings'));
  if (canPop && history.length > 1) {
    history.back();
    return;
  }
  applyNav({ page: nav.page === 'settings' ? lastNonSettingsPage : nav.page, sub: null }, { replace: true });
}

function navigate(nextState, { push = true } = {}) {
  const next = normalizeNav(nextState);
  if (sameNav(next, nav)) return;
  applyNav(next, { push });
}

function setupNavigation() {
  // 初始历史状态
  applyNav({ page: 'transfer', sub: null }, { replace: true });

  document.addEventListener('click', (ev) => {
    const tab = ev.target.closest('.lut-tab[data-tab]');
    if (tab) {
      navigate({ page: tab.dataset.tab, sub: null }, { push: true });
      return;
    }
    const open = ev.target.closest('[data-open]');
    if (open) {
      const key = open.dataset.open;
      const meta = VIEW_META[key];
      if (!meta) return;
      navigate({ page: meta.page, sub: key }, { push: true });
      return;
    }
    const back = ev.target.closest('[data-back]');
    if (back) {
      goBack();
    }
  });

  const gear = document.getElementById('btn-settings');
  if (gear) {
    gear.addEventListener('click', () => {
      if (nav.page === 'settings') goBack();
      else navigate({ page: 'settings', sub: null }, { push: true });
    });
  }

  // 组件内部跳转（例如“去连接相机”“去设置修改”）
  document.addEventListener('a7clut:navigate', (ev) => {
    const d = (ev && ev.detail) || {};
    if (d.settings) {
      navigate({ page: 'settings', sub: null }, { push: true });
      return;
    }
    const meta = d.sub ? VIEW_META[d.sub] : null;
    const page = d.tab || (meta ? meta.page : nav.page);
    const sub = d.sub && meta && meta.page === page ? d.sub : null;
    const next = normalizeNav({ page, sub });
    if (sameNav(next, nav)) return;
    // replace=true：例如连接成功自动进入相册，替换当前历史项，避免返回键退回连接页
    applyNav(next, d.replace ? { replace: true } : { push: true });
  });

  window.addEventListener('popstate', (ev) => {
    applyNav(ev.state || { page: 'transfer', sub: null }, { fromPop: true });
  });

  // 任何页面收到 NFC 标签（含冷启动后原生 late 送达）：先切到连接相机页再自动连接
  document.addEventListener('a7clut:nfc-tag', () => {
    if (nav.sub !== 'transfer-connect') navigate({ page: 'transfer', sub: 'transfer-connect' }, { push: true });
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (nav.sub || nav.page === 'settings') goBack();
  });
}

// 方便在浏览器控制台里改参数/查状态：LutApp.store / LutApp.config / LutLog
window.LutApp = {
  store,
  config: LutConfig,
  viewTags: VIEW_TAGS,
  navigate: (page, sub = null) => navigate({ page, sub }, { push: true }),
};

logInfo('app', '启动', {
  version: LutConfig.version,
  nativeBridge: hasNativeBridge(),
  ua: (typeof navigator !== 'undefined' ? navigator.userAgent : '').slice(0, 120),
});

setupNavigation();

// 冷启动由相机 NFC 标签拉起：把暂存的标签交给连接页组件（会先进连接页再自动连接）
try {
  const pendingNfc = pullPendingNfc();
  if (pendingNfc) {
    window.__lastNfcPayload = pendingNfc;
    window.__lastNfcConsumed = false;
    logInfo('app', 'NFC 拉起', '检测到相机标签，进入连接相机页');
    navigate({ page: 'transfer', sub: 'transfer-connect' }, { push: true });
  }
} catch (_) {}

(async () => {
  try {
    await loadAllPacks();
    logInfo('app', '内置/本地滤镜包加载完成', {
      total: (store.packs || []).length,
      valid: (store.packs || []).filter((p) => p.valid).length,
      selected: store.selectedPackId || '-',
    });
  } catch (e) {
    console.error('[LutApp] 加载滤镜包失败', e);
    logError('app', '加载滤镜包失败', e && (e.stack || e.message || String(e)));
  }
  document.documentElement.dataset.ready = '1';
  logInfo('app', '界面就绪', `view=${nav.page}${nav.sub ? '/' + nav.sub : ''}`);
})();