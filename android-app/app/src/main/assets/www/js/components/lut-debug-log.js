// <lut-debug-log> 页面底部的可折叠调试日志：查看组件调用 / 原生桥请求 / 错误，支持复制
import {
  getLogs, clearLogs, subscribeLogs, formatLogTime, formatLogText,
} from '../core/logger.js';
import { esc, toast } from './ui.js';

const LEVEL_LABEL = { info: 'INFO', warn: 'WARN', error: 'ERR', debug: 'DEBUG' };

export class LutDebugLog extends HTMLElement {
  connectedCallback() {
    if (this._inited) return;
    this._inited = true;

    this.innerHTML = `
      <details class="lut-debug">
        <summary class="lut-debug-summary">
          <span class="lut-debug-title">调试日志</span>
          <span class="lut-debug-count" data-role="count">0 条</span>
          <span class="lut-debug-last" data-role="last">暂无调用</span>
          <span class="lut-debug-hint">点开查看 / 复制</span>
        </summary>
        <div class="lut-debug-body">
          <div class="lut-debug-tools">
            <p class="lut-hint">记录组件调用、相机/滤镜库请求与报错；反馈问题时复制这段日志发我。</p>
            <div class="lut-row lut-row-wrap">
              <button type="button" class="lut-btn small" data-role="copy">复制日志</button>
              <button type="button" class="lut-btn ghost small" data-role="clear">清空</button>
            </div>
          </div>
          <div class="lut-debug-list" data-role="list"></div>
        </div>
      </details>
    `;

    this._els = {
      details: this.querySelector('details'),
      count: this.querySelector('[data-role="count"]'),
      last: this.querySelector('[data-role="last"]'),
      copy: this.querySelector('[data-role="copy"]'),
      clear: this.querySelector('[data-role="clear"]'),
      list: this.querySelector('[data-role="list"]'),
    };

    this._els.copy.addEventListener('click', () => this._copy());
    this._els.clear.addEventListener('click', () => {
      clearLogs();
      toast('调试日志已清空', 'ok');
    });
    this._els.details.addEventListener('toggle', () => {
      if (this._els.details.open) this._paintList();
    });

    this._unsub = subscribeLogs((entry) => {
      this._paintSummary(entry);
      if (this._els.details.open) this._paintList();
    });

    this._paintSummary();
    this._paintList();
  }

  disconnectedCallback() {
    if (this._unsub) this._unsub();
  }

  _paintSummary(latest) {
    const logs = getLogs();
    this._els.count.textContent = `${logs.length} 条`;
    const last = latest || logs[logs.length - 1];
    if (!last) {
      this._els.last.textContent = '暂无调用';
      this._els.last.className = 'lut-debug-last';
    } else {
      this._els.last.textContent = `${last.level === 'error' ? '✕ ' : ''}[${last.component}] ${last.action}`;
      this._els.last.className = `lut-debug-last ${last.level === 'error' ? 'is-error' : (last.level === 'warn' ? 'is-warn' : '')}`;
    }
  }

  _paintList() {
    const logs = getLogs();
    if (!logs.length) {
      this._els.list.innerHTML = '<p class="lut-debug-empty">暂无日志。操作一下上面的按钮，这里会出现调用记录。</p>';
      return;
    }
    // 最新在最上面，方便直接看到刚发生的事
    const rows = logs.slice(-300).reverse().map((e) => {
      const lvl = e.level || 'info';
      return `<div class="lut-log-row ${esc(lvl)}">
        <span class="lut-log-time">${esc(formatLogTime(e.ts))}</span>
        <span class="lut-log-lvl">${esc(LEVEL_LABEL[lvl] || lvl.toUpperCase())}</span>
        <span class="lut-log-msg"><span class="lut-log-comp">[${esc(e.component)}]</span> <b>${esc(e.action)}</b>${e.detail ? ` <span class="lut-log-detail">${esc(e.detail)}</span>` : ''}</span>
      </div>`;
    }).join('');
    this._els.list.innerHTML = rows;
  }

  async _copy() {
    const text = formatLogText(getLogs());
    if (!text) {
      toast('暂无日志可复制', 'info');
      return;
    }
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch (_) {}
    if (!ok) {
      // WebView / 旧浏览器回退：临时 textarea + execCommand
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, ta.value.length);
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch (_) {}
    }
    if (ok) {
      toast('已复制调试日志', 'ok');
    } else {
      // 复制失败时展开日志，让用户手动长按选择
      this._els.details.open = true;
      this._paintList();
      toast('自动复制失败：已展开日志，请手动长按选择复制', 'warn');
    }
  }
}

if (!customElements.get('lut-debug-log')) {
  customElements.define('lut-debug-log', LutDebugLog);
}