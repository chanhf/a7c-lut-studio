// 扫码 / NFC 相机连接信息解析单测（纯 Node）
import assert from 'node:assert/strict';
import { parseCameraPayload, parseWscBytes, parseNfcRecords } from '../app/src/main/assets/www/js/core/camera_payload.js';

function b64(bytes) { return Buffer.from(bytes).toString('base64'); }
function wsc(ssid, pass) {
  const out = [];
  const add = (type, str) => {
    const data = Buffer.from(str, 'utf8');
    out.push((type >> 8) & 0xff, type & 0xff, (data.length >> 8) & 0xff, data.length & 0xff, ...data);
  };
  add(0x1045, ssid);
  if (pass != null) add(0x1027, pass);
  return new Uint8Array(out);
}

let p = parseCameraPayload('W01:S:ABC123;P:pass1234;C:ILCE-7C;');
assert.equal(p.kind, 'wifi'); assert.equal(p.format, 'W01');
assert.equal(p.ssid, 'DIRECT-ABC123:ILCE-7C'); assert.equal(p.password, 'pass1234');

p = parseCameraPayload('W01:S:XYZ;P:12345678;');
assert.equal(p.ssid, 'XYZ'); assert.equal(p.password, '12345678');

p = parseCameraPayload('WIFI:S:My\\;Net;P:p\\\\ass;H:true;;');
assert.equal(p.kind, 'wifi'); assert.equal(p.format, 'WIFI');
assert.equal(p.ssid, 'My;Net'); assert.equal(p.password, 'p\\ass'); assert.equal(p.hidden, true);

p = parseCameraPayload('CAMERA:IP:192.168.122.1;PORT:64321;NAME:A7C');
assert.equal(p.kind, 'camera'); assert.equal(p.ip, '192.168.122.1'); assert.equal(p.port, 64321); assert.equal(p.name, 'A7C');

p = parseCameraPayload('http://192.168.122.1:64321/desc');
assert.equal(p.kind, 'camera'); assert.equal(p.ip, '192.168.122.1'); assert.equal(p.port, 64321);

p = parseCameraPayload('192.168.122.1:7790');
assert.equal(p.kind, 'camera'); assert.equal(p.port, 7790);

p = parseCameraPayload('IP=10.0.0.2;PORT=64322;NAME=CAM');
assert.equal(p.kind, 'camera'); assert.equal(p.ip, '10.0.0.2'); assert.equal(p.port, 64322);

p = parseCameraPayload('{"ssid":"DIRECT-A:ILCE-7C","password":"abc"}');
assert.equal(p.kind, 'wifi'); assert.equal(p.ssid, 'DIRECT-A:ILCE-7C');

assert.equal(parseCameraPayload('hello world'), null);
assert.equal(parseCameraPayload(''), null);

const w = parseWscBytes(wsc('DIRECT-R1:ILCE-7C', '87654321'));
assert.equal(w.ssid, 'DIRECT-R1:ILCE-7C'); assert.equal(w.password, '87654321');

let nfc = parseNfcRecords({ records: [{ tnf: 2, type: 'application/vnd.wfa.wsc', payload: b64(wsc('DIRECT-W:ILCE-7C', 'abcd1234')) }] });
assert.ok(nfc.parsed); assert.equal(nfc.parsed.kind, 'wifi'); assert.equal(nfc.parsed.format, 'WSC');
assert.equal(nfc.parsed.ssid, 'DIRECT-W:ILCE-7C'); assert.equal(nfc.parsed.password, 'abcd1234');
assert.equal(nfc.records.length, 1); assert.ok(nfc.records[0].hex.includes('1045'));

const textPayload = Buffer.concat([Buffer.from([0x02]), Buffer.from('en'), Buffer.from('WIFI:S:DIRECT-T:ILCE-7C;P:12345678;;')]);
nfc = parseNfcRecords({ records: [{ tnf: 1, type: 'T', payload: textPayload.toString('base64') }] });
assert.ok(nfc.parsed); assert.equal(nfc.parsed.ssid, 'DIRECT-T:ILCE-7C'); assert.equal(nfc.parsed.password, '12345678');

// 实测 ILCE-7C 的 application/x-sony-pmm 原始 payload（记录里直接带 SSID/密码）
const pmmHex = '0001000110100000134449524543542d617a45313a494c43452d37431001000844454d4f31323334';
nfc = parseNfcRecords({ records: [
  { tnf: 4, type: 'application/x-sony-pmm', payload: b64(Buffer.from(pmmHex, 'hex')) },
  { tnf: 4, type: 'android.com:pkg', payload: b64(Buffer.from('com.sony.playmemories.mobile')) },
] });
assert.ok(nfc.parsed, 'x-sony-pmm should parse');
assert.equal(nfc.parsed.kind, 'wifi'); assert.equal(nfc.parsed.format, 'SONY-PMM');
assert.equal(nfc.parsed.ssid, 'DIRECT-azE1:ILCE-7C'); assert.equal(nfc.parsed.password, 'DEMO1234');
assert.equal(nfc.records.length, 2);

// 密码为空时也不应把后续记录内容当密码
const pmmNoPass = '0001000110100000134449524543542d617a45313a494c43452d3743';
nfc = parseNfcRecords({ records: [{ tnf: 4, type: 'application/x-sony-pmm', payload: b64(Buffer.from(pmmNoPass, 'hex')) }] });
assert.ok(nfc.parsed); assert.equal(nfc.parsed.ssid, 'DIRECT-azE1:ILCE-7C'); assert.equal(nfc.parsed.password, '');

nfc = parseNfcRecords({ records: [{ tnf: 4, type: 'application/vnd.sony.cam', payload: b64([1, 2, 3, 4, 0xaa]) }] });
assert.equal(nfc.parsed, null); assert.equal(nfc.records.length, 1); assert.ok(nfc.records[0].hex.startsWith('01020304aa'));

nfc = parseNfcRecords({ records: [] });
assert.equal(nfc.parsed, null); assert.equal(nfc.records.length, 0);

console.log('camera payload unit tests OK (all assertions passed)');