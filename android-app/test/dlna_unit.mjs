// DLNA 纯函数单元测试（Node 直接跑，不依赖浏览器）
import assert from 'node:assert/strict';
import { __test__ } from '../app/src/main/assets/www/js/core/dlna.js';

// 说明：parseDidl / parseSoapEnvelope 依赖浏览器 DOMParser，放在 ui_v020_check.cjs 页面内验证。
const { makeOrgUrl, encodeDlnaProto, classifyRes, fileStem, isDateContainer, normalizeItems, matchesKind } = __test__;

// 1. encodeDlnaProto 与旧 dlna_web.py enc_proto 一致（特殊字符编码后还原一致）
const proto = 'http-get:*:image/jpeg:DLNA.ORG_PN=NONE';
const enc = encodeDlnaProto(proto);
assert.equal(decodeURIComponent(enc), proto, 'encodeDlnaProto 解码后应还原');
assert.ok(enc.includes('%2d') && /%2a/i.test(enc) && /%3a/i.test(enc), `特殊字符编码：${enc}`);

// 2. ORG RAW URL 规则（A7C 2.03 实测）
const resUrl = 'http://192.168.122.1:64321/TN_DSC09837.JPG?!2!http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN';
const org = makeOrgUrl(resUrl, 'DSC09837.ARW', 'ARW');
assert.equal(org.split('?')[0], 'http://192.168.122.1:64321/ORG_DSC09837.ARW');
assert.equal(decodeURIComponent(org.split('?')[1]), '!2!http-get:*:image/jpeg:DLNA.ORG_PN=NONE!!!!!', `ORG query 解码：${decodeURIComponent(org.split('?')[1])}`);
const orgJpg = makeOrgUrl(resUrl, 'DSC09837.JPG', 'JPG');
assert.equal(orgJpg.split('?')[0], 'http://192.168.122.1:64321/ORG_DSC09837.JPG');
// 无 objectId 的预览 URL 不应构造出 ORG
assert.equal(makeOrgUrl('http://192.168.122.1:64321/ORG_DSC09837.JPG', 'DSC09837.JPG', 'JPG'), '');

// 3. 资源分类
assert.equal(classifyRes(resUrl, 'http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN'), 'tn');
assert.equal(classifyRes('http://x/SM_DSC1.JPG?!1!x', 'http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_SM'), 'sm');
assert.equal(classifyRes('http://x/LRG_DSC1.JPG?!1!x', 'http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_LRG'), 'lrg');
assert.equal(classifyRes('http://x/ORG_DSC1.ARW?!1!x', ''), 'org');
assert.equal(classifyRes('http://x/CLIP.MP4?!1!x', 'http-get:*:video/mp4:DLNA.ORG_PN=AVC_MP4'), 'video');
assert.equal(fileStem('DSC09837.ARW'), 'DSC09837');
assert.equal(isDateContainer('2026-12-20'), true);
assert.equal(isDateContainer('2026_12_20'), true);
assert.equal(isDateContainer('Photos'), false);

// 6. normalizeItems：合并 JPG+ARW、按日期倒序、仅 JPG 的 RAW 为假
const rawItems = [
  { title: 'DSC09837.JPG', date: '2026-12-20T10:11:12', res: [{ url: resUrl, protocolInfo: 'http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN', resolution: '160x106', size: 5000 }, { url: 'http://192.168.122.1:64321/LRG_DSC09837.JPG?!1!x', protocolInfo: 'http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_LRG', resolution: '1616x1080', size: 980000 }] },
  { title: 'DSC09837.ARW', date: '2026-12-20T10:11:12', res: [{ url: 'http://192.168.122.1:64321/TN_DSC09837.ARW?!2!x', protocolInfo: 'http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN', resolution: '160x106', size: 4800 }] },
  { title: 'DSC09836.JPG', date: '2026-12-21T08:20:00', res: [{ url: 'http://192.168.122.1:64321/TN_DSC09836.JPG?!3!x', protocolInfo: 'http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN', resolution: '160x106', size: 5100 }] },
  { title: 'CLIP0001.MP4', date: '2026-12-22T08:20:00', res: [{ url: 'http://192.168.122.1:64321/ORG_CLIP0001.MP4?!9!video', protocolInfo: 'http-get:*:video/mp4:DLNA.ORG_PN=AVC_MP4', resolution: '', size: 0 }] },
];
const items = normalizeItems(rawItems);
assert.equal(items.length, 2, '视频应跳过');
assert.deepEqual(items.map((i) => i.stem), ['DSC09836', 'DSC09837'], '最新日期在前');
const p37 = items.find((i) => i.stem === 'DSC09837');
assert.equal(p37.hasJpg, true);
assert.equal(p37.hasRaw, true);
assert.equal(p37.rawUrl.split('?')[0], 'http://192.168.122.1:64321/ORG_DSC09837.ARW');
assert.equal(p37.thumbUrl, resUrl);
const p36 = items.find((i) => i.stem === 'DSC09836');
assert.equal(p36.hasJpg, true);
// 相机未单列 ARW 条目时，也用该照片的预览对象 id 合成 ORG RAW 地址，RAW 按钮仍可见（真没有 RAW 时下载返回 404）
assert.equal(p36.hasRaw, true);
assert.equal(p36.rawDerived, true);
assert.equal(p36.rawUrl.split('?')[0], 'http://192.168.122.1:64321/ORG_DSC09836.ARW');
assert.ok(decodeURIComponent(p36.rawUrl).includes('!3!http-get:*:image/jpeg:DLNA.ORG_PN=NONE'), p36.rawUrl);
assert.equal(p37.rawDerived, false);
assert.equal(p37.hasRawEntry, true, 'DSC09837 机身明确带 ARW 条目');
assert.equal(p37.hasJpgEntry, true, 'DSC09837 机身明确带 JPG 条目');
assert.equal(p37.rawName, 'DSC09837.ARW', 'RAW 视图名称使用 .ARW');
const defaultThree = [p37, p36];
assert.equal(p36.hasRawEntry, false, 'DSC09836 仅 JPG，不应被 RAW 筛选命中');
assert.equal(p36.hasJpgEntry, true, 'DSC09836 应被 JPG 筛选命中');
assert.equal(matchesKind(p37, 'raw', defaultThree), true);
assert.equal(matchesKind(p37, 'jpg', defaultThree), true);
assert.equal(matchesKind(p36, 'raw', defaultThree), false);
assert.equal(matchesKind(p36, 'jpg', defaultThree), true);
// RAW 筛选必须只认机身明确列出的 ARW 条目/资源；仅 JPG 照片即使能猜 ORG 地址也不能混进 RAW
assert.equal(matchesKind(p36, 'raw'), false);
assert.equal(matchesKind(p36, 'raw', [p36]), false, '单独一个 JPG 日期也不能被 RAW 筛选命中');
assert.equal(matchesKind(p37, 'raw'), true);

// 仅 ARW 条目：RAW 筛选命中，JPG 筛选不命中
const arwOnly = normalizeItems([
  { title: 'DSC00002.ARW', date: '2026-12-02', res: [{ url: 'http://x/TN_DSC00002.ARW?!8!x', protocolInfo: 'http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN', resolution: '160x106', size: 10 }] },
])[0];
assert.equal(arwOnly.hasRawEntry, true);
assert.equal(arwOnly.hasJpgEntry, false);
assert.equal(matchesKind(arwOnly, 'raw', [arwOnly]), true);
assert.equal(matchesKind(arwOnly, 'jpg', [arwOnly]), false);

// 7. 旧格式：ARW 资源挂在 JPG item 下（url 里带 .ARW）
const items2 = normalizeItems([
  { title: 'DSC00001.JPG', date: '2026-12-01', res: [
    { url: 'http://192.168.122.1:64321/TN_DSC00001.JPG?!7!x', protocolInfo: 'http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN', resolution: '160x106', size: 10 },
    { url: 'http://192.168.122.1:64321/ORG_DSC00001.ARW?!7!x', protocolInfo: 'http-get:*:image/jpeg:DLNA.ORG_PN=NONE', resolution: '', size: 20 },
  ] },
]);
assert.equal(items2.length, 1);
assert.equal(items2[0].hasRaw, true);
assert.equal(items2[0].hasJpg, true);

console.log('DLNA unit tests OK (all assertions passed)');