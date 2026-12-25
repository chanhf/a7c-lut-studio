// 组件调用日志：排错用的轻量环形日志。写入内存 + 控制台（Android 端会进 logcat）
// 页面底部 <lut-debug-log> 展示，也暴露 window.LutLog 方便远程调试。

const MAX_ENTRIES = 600;
const PERSIST_KEY = 'a7clut.logs.v1';
const PERSIST_MAX = 300;
const entries = [];
const listeners = new Set();
let seq = 0;
let persistTimer = null;

// 恢复上一次会话最后 300 条日志，避免 App 被杀/重开后丢失 NFC、连接失败现场
try {
  const saved = JSON.parse(localStorage.getItem(PERSIST_KEY) || '[]');
  if (Array.isArray(saved)) {
    for (const e of saved.slice(-PERSIST_MAX)) {
      if (!e || !e.action) continue;
      entries.push({
        id: ++seq,
        ts: Number(e.ts) || Date.now(),
        level: e.level || 'info',
        component: String(e.component || 'app'),
        action: String(e.action || ''),
        detail: String(e.detail || ''),
      });
    }
  }
} catch (_) {}

function persistNow() {
  try {
    const list = entries.slice(-PERSIST_MAX).map((e) => ({
      ts: e.ts, level: e.level, component: e.component, action: e.action, detail: e.detail,
    }));
    localStorage.setItem(PERSIST_KEY, JSON.stringify(list));
  } catch (_) {}
}

function schedulePersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistNow();
  }, 500);
}

if (typeof window !== 'undefined') {
  try {
    window.addEventListener('pagehide', persistNow);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') persistNow(); });
  } catch (_) {}
}

function stringifyDetail(detail) {
  if (detail === undefined || detail === null) return '';
  if (typeof detail === 'string') return detail;
  if (detail instanceof Error) return detail.message || String(detail);
  try {
    return JSON.stringify(detail, (_k, v) => (v instanceof Uint8Array ? `Uint8Array(${v.length})` : v));
  } catch (_) {
    return String(detail);
  }
}

function emit(entry) {
  for (const fn of listeners) {
    try { fn(entry, entries); } catch (_) {}
  }
}

export function log(component, action, detail = '', level = 'info') {
  const entry = {
    id: ++seq,
    ts: Date.now(),
    level: level || 'info',
    component: String(component || 'app'),
    action: String(action || ''),
    detail: stringifyDetail(detail),
  };
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);

  const line = `[${entry.component}] ${entry.action}${entry.detail ? ' · ' + entry.detail : ''}`;
  try {
    if (entry.level === 'error') console.error(line);
    else if (entry.level === 'warn') console.warn(line);
    else if (entry.level === 'debug') console.debug(line);
    else console.info(line);
  } catch (_) {}

  schedulePersist();
  emit(entry);
  return entry;
}

export const logInfo = (component, action, detail) => log(component, action, detail, 'info');
export const logWarn = (component, action, detail) => log(component, action, detail, 'warn');
export const logError = (component, action, detail) => log(component, action, detail, 'error');
export const logDebug = (component, action, detail) => log(component, action, detail, 'debug');

export function getLogs() {
  return entries.slice();
}

export function clearLogs() {
  entries.length = 0;
  try { localStorage.removeItem(PERSIST_KEY); } catch (_) {}
  emit(null);
}

export function subscribeLogs(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function formatLogTime(ts) {
  const d = new Date(ts);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

export function formatLogText(list) {
  const rows = list || entries;
  return rows.map((e) => {
    const t = formatLogTime(e.ts);
    const lvl = e.level === 'info' ? 'INFO' : e.level.toUpperCase();
    return `${t} ${lvl.padEnd(5)} [${e.component}] ${e.action}${e.detail ? ' :: ' + e.detail : ''}`;
  }).join('\n');
}

export function installGlobalErrorLogging() {
  if (typeof window === 'undefined' || window.__lutErrorLogInstalled) return;
  window.__lutErrorLogInstalled = true;
  window.addEventListener('error', (ev) => {
    const msg = ev && ev.message ? ev.message : '未知错误';
    const where = ev && ev.filename ? ` @ ${ev.filename}:${ev.lineno || 0}` : '';
    logError('window', 'error', msg + where);
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const r = ev && ev.reason;
    logError('window', 'unhandledrejection', (r && (r.stack || r.message)) || String(r));
  });
}

export function installConsoleFacade() {
  if (typeof window === 'undefined') return;
  window.LutLog = {
    log, info: logInfo, warn: logWarn, error: logError, debug: logDebug,
    getLogs, clearLogs, formatLogText,
  };
}