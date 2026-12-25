// 组件通用小工具
export function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmtSize(n) {
  const v = Number(n) || 0;
  if (v >= 1024 * 1024) return `${(v / (1024 * 1024)).toFixed(2)} MB`;
  if (v >= 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${v} B`;
}

export function toast(message, kind = '', ms = 2400) {
  let root = document.getElementById('toast-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'toast-root';
    document.body.appendChild(root);
  }
  const el = document.createElement('div');
  el.className = `lut-toast ${kind}`.trim();
  el.textContent = String(message || '');
  root.appendChild(el);
  // 连续操作时不堆积太多提示，最多保留 3 条
  while (root.children.length > 3) root.removeChild(root.firstChild);
  setTimeout(() => {
    if (el.parentNode) el.parentNode.removeChild(el);
  }, ms);
}

export function errText(e) {
  if (!e) return '未知错误';
  if (typeof e === 'string') return e;
  return e.message || e.error || String(e);
}