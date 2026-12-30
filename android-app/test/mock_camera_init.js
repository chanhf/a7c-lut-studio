// 测试用原生桥 mock（Playwright addInitScript 注入）：
// 模拟 AndroidLut.httpRequest / downloadUrl / pick*，覆盖相机 DLNA 64321、LUT 7790 与缩略图。
(() => {
  if (window.__mockBridgeInstalled) return;
  window.__mockBridgeInstalled = true;

  const TINY_JPEG_B64 = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

  function b64FromText(text) {
    const bytes = new TextEncoder().encode(String(text));
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function b64FromBytes(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function bytesFromB64(b64) {
    if (!b64) return new Uint8Array(0);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  function textFromB64(b64) {
    if (!b64) return '';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    try { return new TextDecoder().decode(bytes); } catch (_) { return bin; }
  }

  window.__mockState = {
    log: [],
    deleted: new Set(),
    uploadCount: 0,
    downloadBytes: { ARW: 524288, JPG: 262144 },
    files: {}, // 模拟手机「下载/A7CLUT」里的实际文件 { name: {name,size,time,path,mime} }
    pendingNfc: '', // 模拟冷启动 NFC pending JSON
    cameraOrder: [], // 模拟 /setting/a7c/order.txt
    cameraOrderPuts: [],
    cameraPackBytes: {}, // name -> base64，模拟 SD 上包的原始 .bin
    cameraPackPuts: [], // [{name, bodyB64, count}] 相机包覆盖上传记录
    externalUrls: [], // openExternal 打开过的系统浏览器地址
    githubRelease: {
      tag_name: 'v0.3.21',
      html_url: 'https://github.com/chanhf/a7c-lut-studio/releases/tag/v0.3.21',
      body: 'mock release',
      assets: [{
        name: 'A7C-LUT-Studio-v0.3.21.apk',
        browser_download_url: 'https://github.com/chanhf/a7c-lut-studio/releases/download/v0.3.21/A7C-LUT-Studio-v0.3.21.apk',
      }],
    }, // 设为 {__error: 403} 可模拟 GitHub 接口失败
  };
  window.__mockLog = window.__mockState.log;

  function log(kind, data) {
    window.__mockState.log.push({ kind, ...data });
  }

  const DIDL = `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">
  <item id="1" parentID="PushRoot" restricted="1">
    <dc:title>DSC09837.JPG</dc:title><dc:date>2026-12-20T10:11:12</dc:date>
    <res protocolInfo="http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN" resolution="160x106" size="5000">http://192.168.122.1:64321/TN_DSC09837.JPG?!1!http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN</res>
    <res protocolInfo="http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_LRG" resolution="1616x1080" size="980000">http://192.168.122.1:64321/LRG_DSC09837.JPG?!1!http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_LRG</res>
  </item>
  <item id="2" parentID="PushRoot" restricted="1">
    <dc:title>DSC09837.ARW</dc:title><dc:date>2026-12-20T10:11:12</dc:date>
    <res protocolInfo="http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN" resolution="160x106" size="4800">http://192.168.122.1:64321/TN_DSC09837.ARW?!2!http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN</res>
  </item>
  <item id="3" parentID="PushRoot" restricted="1">
    <dc:title>DSC09836.JPG</dc:title><dc:date>2026-12-21T08:20:00</dc:date>
    <res protocolInfo="http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN" resolution="160x106" size="5100">http://192.168.122.1:64321/TN_DSC09836.JPG?!3!http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN</res>
    <res protocolInfo="http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_LRG" resolution="1616x1080" size="990000">http://192.168.122.1:64321/LRG_DSC09836.JPG?!3!http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_LRG</res>
  </item>
  <item id="4" parentID="PushRoot" restricted="1">
    <dc:title>DSC09835.JPG</dc:title><dc:date>2026-12-19T09:00:00</dc:date>
    <res protocolInfo="http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN" resolution="160x106" size="4900">http://192.168.122.1:64321/TN_DSC09835.JPG?!4!http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN</res>
    <res protocolInfo="http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_SM" resolution="640x426" size="140000">http://192.168.122.1:64321/SM_DSC09835.JPG?!4!http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_SM</res>
  </item>
  <item id="5" parentID="PushRoot" restricted="1">
    <dc:title>DSC09835.ARW</dc:title><dc:date>2026-12-19T09:00:00</dc:date>
    <res protocolInfo="http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN" resolution="160x106" size="4800">http://192.168.122.1:64321/TN_DSC09835.ARW?!5!http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN</res>
  </item>
  <item id="9" parentID="PushRoot" restricted="1">
    <dc:title>CLIP0001.MP4</dc:title><dc:date>2026-12-18T09:00:00</dc:date>
    <res protocolInfo="http-get:*:video/mp4:DLNA.ORG_PN=AVC_MP4_BL_CIF15_AAC">http://192.168.122.1:64321/ORG_CLIP0001.MP4?!9!video</res>
  </item>
</DIDL-Lite>`;

  const ARW_ONLY_ITEM = `<item id="6" parentID="PushRoot" restricted="1">
    <dc:title>DSC09834.ARW</dc:title><dc:date>2026-12-18T09:00:00</dc:date>
    <res protocolInfo="http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN" resolution="160x106" size="4700">http://192.168.122.1:64321/TN_DSC09834.ARW?!6!http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN</res>
  </item>
</DIDL-Lite>`;

  function fullDidl() {
    if (!window.__MOCK_ARW_ONLY__) return DIDL;
    return DIDL.replace('</DIDL-Lite>', ARW_ONLY_ITEM);
  }

  const DESC = `<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0"><device><friendlyName>ILCE-7C</friendlyName>
<serviceList>
<service><serviceType>urn:schemas-upnp-org:service:ContentDirectory:1</serviceType><controlURL>/upnp/control/ContentDirectory</controlURL></service>
<service><serviceType>urn:schemas-sony-com:service:XPushList:1</serviceType><controlURL>/upnp/control/XPushList</controlURL></service>
</serviceList></device></root>`;

  function soap(bodyXml) {
    return `<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>${bodyXml}</s:Body></s:Envelope>`;
  }
  function packList() {
    const all = [
      { name: 'demo', active: false, valid: true, version: 2, count: 18, size: 38832 },
      { name: 'film', active: true, valid: true, version: 2, count: 3, size: 6200 },
    ];
    const left = all.filter((p) => !window.__mockState.deleted.has(p.name));
    if (left.length && !left.some((p) => p.active)) left[0].active = true;
    return left;
  }
  function jsonPayload(status, obj) {
    return { ok: status >= 200 && status < 300, status, base64: b64FromText(JSON.stringify(obj)), error: status >= 400 ? `HTTP ${status}` : '' };
  }
  function packMetaFromBytes(name, bytes) {
    if (!bytes || bytes.length < 24) return null;
    const magic = String.fromCharCode(...bytes.subarray(0, 8));
    if (magic !== 'ZVLOOK01') return null;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const version = dv.getUint32(8, true);
    const count = dv.getUint32(12, true);
    const stride = dv.getUint32(16, true);
    const looks = [];
    for (let i = 0; i < count; i += 1) {
      const e = 20 + i * stride;
      let idEnd = e;
      while (idEnd < e + 32 && bytes[idEnd] !== 0) idEnd += 1;
      let nameEnd = e + 32;
      while (nameEnd < e + 96 && bytes[nameEnd] !== 0) nameEnd += 1;
      let id = '', nm = '';
      try { id = new TextDecoder().decode(bytes.subarray(e, idEnd)); } catch (_) {}
      try { nm = new TextDecoder().decode(bytes.subarray(e + 32, nameEnd)); } catch (_) {}
      looks.push({
        slot: i + 1, code: id.slice(0, 4).toUpperCase(), name: nm,
        adjust: {
          contrast: dv.getInt8(e + 104), highlights: dv.getInt8(e + 105), shadows: dv.getInt8(e + 106),
          saturation: dv.getInt8(e + 107), fade: dv.getUint8(e + 108),
        },
        grid: (dv.getUint32(e + 100, true) & 1) !== 0,
      });
    }
    const packs = packList();
    return {
      name, valid: true, version, count, size: bytes.length,
      active: name === ((packs.find((p) => p.active) || {}).name || ''),
      looks,
    };
  }

  function handleHttp(method, url, headers, bodyText, bodyB64) {
    // GitHub 最新 Release（版本检查）
    if (/api\.github\.com\/repos\/chanhf\/a7c-lut-studio\/releases\/latest/.test(url)) {
      const rel = window.__mockState.githubRelease || {};
      if (rel.__error) return { ok: false, status: rel.__error, base64: '', error: `HTTP ${rel.__error}` };
      return jsonPayload(200, rel);
    }
    // 缩略图
    if (/\/TN_[^/]+/.test(url)) {
      return { ok: true, status: 200, base64: TINY_JPEG_B64, error: '' };
    }
    if (/\/LRG_[^/]+/.test(url) || /\/SM_[^/]+/.test(url)) {
      return { ok: true, status: 200, base64: window.__MOCK_PREVIEW_B64__ || TINY_JPEG_B64, error: '' };
    }
    // DLNA 描述
    if (url.includes(':64321/DmsDescPush.xml')) {
      return { ok: true, status: 200, base64: b64FromText(DESC), error: '' };
    }
    if (url.includes(':64321/dd.xml') || url.includes(':64321/DmsDesc.xml')) {
      return { ok: false, status: 404, base64: '', error: 'HTTP 404' };
    }
    // DLNA SOAP（按 A7C 2.03 原厂协议：XPlsDesc 只有 X_GetPushRoot，没有 X_GetContentList）
    if (url.includes(':64321/upnp/control/XPushList')) {
      const am = bodyText.match(/<u:(X_[A-Za-z]+)/);
      if (am) log('soap', { action: am[1] });
      if (bodyText.includes('X_TransferStart')) {
        return { ok: true, status: 200, base64: b64FromText(soap('<u:X_TransferStartResponse xmlns:u="urn:schemas-sony-com:service:XPushList:1"/>')), error: '' };
      }
      if (bodyText.includes('X_TransferEnd')) {
        return { ok: true, status: 200, base64: b64FromText(soap('<u:X_TransferEndResponse xmlns:u="urn:schemas-sony-com:service:XPushList:1"/>')), error: '' };
      }
      if (bodyText.includes('X_GetPushRoot')) {
        return { ok: true, status: 200, base64: b64FromText(soap('<u:X_GetPushRootResponse xmlns:u="urn:schemas-sony-com:service:XPushList:1"><ObjectID>PushRoot</ObjectID></u:X_GetPushRootResponse>')), error: '' };
      }
      return { ok: false, status: 500, base64: '', error: 'HTTP 500' };
    }
    // 原厂 ContentDirectory Browse（Result 内为转义 DIDL；真实机身 DateView 返回日期目录）
    if (url.includes(':64321/upnp/control/ContentDirectory')) {
      const am = bodyText.match(/<u:(Browse)/);
      if (am) log('soap', { action: 'Browse' });
      const startM = bodyText.match(/<StartingIndex>(\d+)<\/StartingIndex>/);
      const start = startM ? Number(startM[1]) : 0;
      const countM = bodyText.match(/<RequestedCount>(\d+)<\/RequestedCount>/);
      const reqCount = countM ? Number(countM[1]) : 0;
      const sortM = bodyText.match(/<SortCriteria>([\s\S]*?)<\/SortCriteria>/);
      const sortCriteria = sortM ? sortM[1].trim() : '';
      const cidM = bodyText.match(/<ObjectID>([^<]*)<\/ObjectID>/);
      const cid = cidM ? cidM[1] : 'PushRoot';
      log('browse', { cid, start, sort: sortCriteria, reqCount });
      const allItems = DIDL.match(/<item[\s\S]*?<\/item>/g) || [];
      const pick = (...ids) => allItems.filter((x) => ids.some((id) => x.includes(`<item id="${id}"`))).join('\n');
      const cont = (id, title, childCount = 0) => `<container id="${id}" parentID="PushRoot" restricted="1" childCount="${childCount}"><dc:title>${title}</dc:title><upnp:class>object.container</upnp:class></container>`;
      let inner = '';
      let total = 0;
      let delayMs = 12;
      // 大相册排序测试：模拟 A7C 真实行为——根日期目录旧→新、单目录 60 张、每次最多回 50 条；
      // 默认升序（旧编号在前），SortCriteria 以 '-' 开头才降序。__MOCK_IGNORE_SORT__ 可强制忽略排序走尾部倒读兜底。
      if (window.__MOCK_A7C_BIG__) {
        const ignoreSort = !!window.__MOCK_IGNORE_SORT__;
        const makeBigItem = (n, date) => {
          const stem = `DSC${n}`;
          return `<item id="b${n}" parentID="${date}" restricted="1"><dc:title>${stem}.JPG</dc:title><dc:date>${date}T10:00:00</dc:date><res protocolInfo="http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN" resolution="160x106" size="5000">http://192.168.122.1:64321/TN_${stem}.JPG?!b${n}!http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN</res></item>`;
        };
        if (cid === 'PushRoot' || cid === 'PhotoRoot' || cid === '0') {
          if (start > 0) inner = '';
          else inner = cont('2026-12-19', '2026-12-19', 3) + cont('2026-12-21', '2026-12-21', 60);
          total = start > 0 ? 2 : 2;
          delayMs = 20;
        } else if (cid === '2026-12-21' || cid === '2026-12-19') {
          const numbers = cid === '2026-12-21'
            ? Array.from({ length: 60 }, (_, i) => 10001 + i)
            : [9901, 9902, 9903];
          let list = numbers.map((n) => makeBigItem(n, cid));
          if (!ignoreSort && sortCriteria.trim().startsWith('-')) list = list.reverse();
          total = list.length;
          const cap = Math.min(reqCount || 50, 50);
          const pageItems = list.slice(start, start + cap);
          inner = pageItems.join('\n');
          delayMs = 35;
        }
      } else if (window.__MOCK_PROGRESSIVE__) {
        // 渐进读取模拟：根先返回 3 个日期目录；各目录按不同延迟返回照片，验证“边读边显示”
        if (start > 0) inner = '';
        else if (cid === 'PushRoot' || cid === 'PhotoRoot' || cid === '0') {
          inner = cont('2026-12-21', '2026-12-21', 1) + cont('2026-12-20', '2026-12-20', 1) + cont('2026-12-19', '2026-12-19', 1);
          delayMs = 10;
        } else if (cid === '2026-12-21') { inner = pick('3'); delayMs = 20; }
        else if (cid === '2026-12-20') { inner = pick('1', '2'); delayMs = 650; }
        else if (cid === '2026-12-19') { inner = pick('4', '5', '9'); delayMs = 950; }
      } else if (window.__MOCK_JPG_ONLY_DATE__) {
        // RAW 筛选回归：日期 2026-12-21 只有纯 JPG（无 ARW），日期 2026-12-20 才有 JPG+ARW
        if (start > 0) inner = '';
        else if (cid === 'PushRoot' || cid === 'PhotoRoot' || cid === '0') {
          inner = cont('2026-12-21', '2026-12-21', 1) + cont('2026-12-20', '2026-12-20', 2);
          delayMs = 10;
        } else if (cid === '2026-12-21') { inner = pick('3'); delayMs = 15; }
        else if (cid === '2026-12-20') { inner = pick('1', '2'); delayMs = 700; }
      } else if (window.__MOCK_DATE_ONLY__) {
        // 选日期只读该日期测试：根返回 3 个日期（带 childCount 张数）；旧日期很慢，选中 12-20 后不应等 12-19
        if (start > 0) inner = '';
        else if (cid === 'PushRoot' || cid === 'PhotoRoot' || cid === '0') {
          inner = cont('2026-12-21', '2026-12-21', 1) + cont('2026-12-20', '2026-12-20', 1) + cont('2026-12-19', '2026-12-19', 1);
          delayMs = 10;
        } else if (cid === '2026-12-21') { inner = pick('3'); delayMs = 15; }
        else if (cid === '2026-12-20') { inner = pick('1', '2'); delayMs = 180; }
        else if (cid === '2026-12-19') { inner = pick('4', '5', '9'); delayMs = window.__MOCK_FAST_19__ ? 70 : 1800; }
      } else if (start === 0 && (cid === 'PushRoot' || cid === 'PhotoRoot' || cid === '0')) {
        inner = fullDidl();
      }
      const didlWrap = (frag) => `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">${frag}</DIDL-Lite>`;
      const payload = inner.trim().startsWith('<DIDL-Lite') ? inner : (inner.trim() ? didlWrap(inner) : '');
      const n = (payload.match(/<(?:item|container)\b/g) || []).length;
      if (!total) total = n;
      const esc = payload.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const body = `<u:BrowseResponse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1"><Result>${esc}</Result><NumberReturned>${n}</NumberReturned><TotalMatches>${total}</TotalMatches></u:BrowseResponse>`;
      return { ok: true, status: 200, delayMs, base64: b64FromText(soap(body)), error: '' };
    }
    // 相机 7790
    if (url.includes(':7790/api/v1/info')) {
      return jsonPayload(200, { ok: true, sd_mounted: true, dir: 'A:/ZVC', token_required: false, web_assets: true, version: 1 });
    }
    if (url.includes(':7790/api/v1/order')) {
      if (method === 'GET') {
        return jsonPayload(200, { ok: true, names: window.__mockState.cameraOrder || [] });
      }
      if (method === 'PUT') {
        const names = String(bodyText || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        window.__mockState.cameraOrder = names;
        window.__mockState.cameraOrderPuts.push(names);
        return jsonPayload(200, { ok: true, count: names.length });
      }
    }
    if (url.includes(':7790/api/v1/packs')) {
      const u = new URL(url);
      const path = u.pathname;
      if (method === 'GET' && path === '/api/v1/packs') {
        const packs = packList();
        const active = (packs.find((p) => p.active) || {}).name || '';
        return jsonPayload(200, { ok: true, active, packs });
      }
      const m = path.match(/^\/api\/v1\/packs\/(.+)$/);
      const name = m ? decodeURIComponent(m[1]) : '';
      if (method === 'PUT') {
        window.__mockState.uploadCount += 1;
        if (window.__mockRejectNonAsciiPacks && /[^\x20-\x7E]/.test(name)) {
          return jsonPayload(400, { ok: false, error: 'bad_name', message: 'name must be [A-Za-z0-9._-], 1..56 chars, not leading dot' });
        }
        const overwrite = u.searchParams.get('overwrite') === '1';
        if (!overwrite && (name === 'demo' || name === 'film' || name.startsWith('default') || name.startsWith('zvlook'))) {
          return jsonPayload(409, { ok: false, error: 'exists', message: 'SD 上已存在同名包 ' + name });
        }
        const bytes = bytesFromB64(bodyB64);
        window.__mockState.cameraPackBytes[name] = bodyB64;
        const meta = packMetaFromBytes(name, bytes);
        const rec = {
          name, bodyB64, overwrite,
          count: meta ? meta.count : 18,
          order: meta && meta.looks ? meta.looks.map((l) => l.name) : [],
        };
        window.__mockState.cameraPackPuts.push(rec);
        return jsonPayload(200, {
          ok: true, overwritten: overwrite,
          pack: meta ? { ...meta, looks: meta.looks } : { name, valid: true, version: 2, count: 18, size: 38832 },
        });
      }
      if (method === 'GET') {
        if (window.__mockState.deleted.has(name) || !name) return jsonPayload(404, { ok: false, error: 'not_found', message: 'no such pack' });
        if (u.searchParams.get('raw') === '1') {
          const b64 = window.__mockState.cameraPackBytes[name];
          if (!b64) return jsonPayload(404, { ok: false, error: 'not_found', message: 'no raw pack in mock' });
          return { ok: true, status: 200, base64: b64, error: '' };
        }
        const stored = window.__mockState.cameraPackBytes[name]
          ? packMetaFromBytes(name, bytesFromB64(window.__mockState.cameraPackBytes[name]))
          : null;
        return jsonPayload(200, {
          ok: true,
          pack: stored || {
            name, valid: true, version: 2, count: 18, active: name === 'demo', size: 38832,
            looks: [
              { slot: 1, code: 'ST', name: 'Standard', adjust: { contrast: 0, highlights: 0, shadows: 0, saturation: 0, fade: 0 }, grid: false },
              { slot: 2, code: 'FL', name: 'Film', adjust: { contrast: 3, highlights: -2, shadows: 2, saturation: -4, fade: 2 }, grid: true },
            ],
          },
        });
      }
      if (method === 'DELETE') {
        window.__mockState.deleted.add(name);
        const wasActive = name === 'demo';
        const fallback = wasActive ? ((packList()[0] || {}).name || '') : '';
        return jsonPayload(200, { ok: true, deleted: name, was_active: wasActive, fallback });
      }
    }
    return { ok: false, status: 0, error: `mock: no route ${method} ${url}`, base64: '' };
  }

  window.AndroidLut = {
    httpRequest(id, method, url, headersJson, bodyB64) {
      let headers = {};
      try { headers = JSON.parse(headersJson || '{}'); } catch (_) {}
      const bodyText = textFromB64(bodyB64 || '');
      log('http', { method, url, status: 0, headers });
      const payload = handleHttp(method, url, headers, bodyText, bodyB64);
      log('http-result', { method, url, status: payload.status });
      const delayMs = typeof payload.delayMs === 'number' ? payload.delayMs : (payload.status === 409 ? 30 : 12);
      const { delayMs: _delay, ...wire } = payload;
      setTimeout(() => {
        try { window.__lutNative.onHttp(id, JSON.stringify(wire)); } catch (e) { console.error('mock onHttp', e); }
      }, delayMs);
    },
    scanQr(id) {
      log('scanQr', {});
      setTimeout(() => {
        try {
          window.__lutNative.onQrScan(id, true, window.__mockState.qrText || 'W01:S:ABC123;P:pass1234;C:ILCE-7C;', '');
        } catch (e) { console.error('mock onQrScan', e); }
      }, 15);
    },
    connectWifi(id, ssid, password) {
      log('wifi', { ssid, pwdLen: String(password || '').length });
      window.__mockState.wifi = { ssid, password };
      setTimeout(() => {
        try { window.__lutNative.onWifiConnect(id, true, '已添加并连接 Wi-Fi「' + ssid + '」'); } catch (e) { console.error('mock onWifiConnect', e); }
      }, 15);
    },
    joinWifi(id, ssid, password) {
      log('joinWifi', { ssid, pwdLen: String(password || '').length });
      window.__mockState.wifi = { ssid, password };
      setTimeout(() => {
        try { window.__lutNative.onWifiConnect(id, true, '已连接相机热点「' + ssid + '」'); } catch (e) { console.error('mock onWifiConnect', e); }
      }, 15);
    },
    bleWake(id) {
      log('bleWake', {});
      const steps = ['开始蓝牙唤醒流程…', 'GATT 已连接，开启 CC01 通知…', '读取 CC06 SSID=DIRECT-BLE:ILCE-7C', '蓝牙唤醒成功：已通过蓝牙唤醒相机热点'];
      steps.forEach((m, i) => setTimeout(() => {
        try { window.__lutNative.onBleLog(id, m); } catch (_) {}
      }, 8 * i));
      setTimeout(() => {
        try { window.__lutNative.onBleWake(id, true, 'DIRECT-BLE:ILCE-7C', 'blepass8', '已通过蓝牙唤醒相机热点', 2); } catch (_) {}
      }, 60);
    },
    consumePendingNfc() {
      const v = window.__mockState.pendingNfc || '';
      window.__mockState.pendingNfc = '';
      return v;
    },
    nfcStatus() {
      return JSON.stringify({ available: true, enabled: true });
    },
    listDownloads() {
      const files = Object.values(window.__mockState.files || {});
      return JSON.stringify({ ok: true, files });
    },
    openDownload(id, fileName) {
      log('openDownload', { name: fileName });
      const exists = !!(window.__mockState.files || {})[fileName];
      setTimeout(() => {
        try { window.__lutNative.onFileAction(id, exists, 'open', fileName, exists ? '已打开' : '找不到文件（可能已被删除）'); } catch (_) {}
      }, 10);
    },
    deleteDownload(id, fileName) {
      log('deleteDownload', { name: fileName });
      const files = window.__mockState.files || {};
      const exists = !!files[fileName];
      delete files[fileName];
      setTimeout(() => {
        try { window.__lutNative.onFileAction(id, exists, 'delete', fileName, exists ? '已删除文件' : '找不到文件（可能已被删除）'); } catch (_) {}
      }, 10);
    },
    downloadUrl(id, url, fileName, headersJson) {
      log('download', { url, fileName, headersJson });
      const isRaw = /\.ARW(\?|$)/i.test(url) || /\.ARW$/i.test(fileName);
      // 模拟真实相机：只有 JPG 的照片（DSC09836）没有 ORG RAW，请求返回 404
      if (isRaw && /DSC09836/i.test(fileName)) {
        setTimeout(() => {
          try { window.__lutNative.onDownload(id, false, '', 0, 'HTTP 404'); } catch (_) {}
        }, 20);
        return;
      }
      const total = isRaw ? window.__mockState.downloadBytes.ARW : window.__mockState.downloadBytes.JPG;
      const steps = [0.2, 0.55, 1];
      steps.forEach((ratio, i) => {
        setTimeout(() => {
          try { window.__lutNative.onDownloadProgress(id, Math.round(total * ratio), total); } catch (_) {}
          if (i === steps.length - 1) {
            window.__mockState.files[fileName] = {
              name: fileName, size: total, time: Date.now(),
              path: `下载/A7CLUT/${fileName}`, mime: isRaw ? 'image/x-sony-arw' : 'image/jpeg',
            };
            try { window.__lutNative.onDownload(id, true, `下载/A7CLUT/${fileName}`, total, ''); } catch (_) {}
          }
        }, 25 * (i + 1));
      });
    },
    pickBin() {},
    pickImage() {},
    openExternal(url) {
      const u = String(url || '');
      log('openExternal', { url: u });
      window.__mockState.externalUrls.push(u);
    },
    toast() {},
  };
})();