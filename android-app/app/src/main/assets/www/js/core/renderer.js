// A7C Look 预览渲染器（纯 JS，按上游 a7c_lut_studio/backend_render.py 移植）。
//
// 两种输入：
//   1) renderLookPixels(...)      —— sRGB RGBA，先反推 camera-linear 近似（JPG/PNG 用）
//   2) renderLinearPixels(...)    —— 预解码 camera-linear（Float32 RGB 0..1，ARW 用）
// 统一管线：matrix/1024 → gamma96（与 STOCK_GAMMA 按强度混合 + tone10）→ 8 项 coef 色度
//          → 405 网格（5×9×9 非线性压扩）→ 8bit RGBA。
import { LutConfig } from '../config.js';

export const STOCK_GAMMA10 = [
  15, 30, 47, 63, 80, 97, 113, 129, 145, 160, 174, 188,
  201, 214, 226, 239, 250, 262, 273, 285, 296, 307, 318, 329,
  340, 351, 361, 372, 383, 393, 403, 413, 431, 448, 464, 479,
  493, 506, 518, 531, 542, 554, 565, 577, 588, 599, 609, 620,
  640, 658, 675, 691, 706, 720, 734, 746, 758, 769, 779, 788,
  797, 806, 814, 821, 850, 877, 898, 914, 929, 942, 953, 961,
  972, 982, 989, 996, 1003, 1009, 1016, 1023, 1023, 1023, 1023,
  1023, 1023, 1023, 1023, 1023, 1023,
];

const STOCK_GAMMA_CAL = [
  15, 30, 47, 63, 80, 97, 113, 129, 144, 159, 174, 188, 201, 214, 226, 238,
  250, 262, 273, 284, 295, 307, 318, 329, 340, 350, 361, 372, 382, 393, 403, 412,
  430, 448, 463, 478, 492, 505, 518, 530, 542, 553, 565, 576, 587, 598, 609, 619,
  639, 657, 674, 690, 705, 720, 733, 745, 757, 768, 778, 788, 796, 805, 813, 821,
  835, 849, 863, 876, 887, 897, 905, 913, 920, 928, 934, 941, 946, 952, 956, 960,
  971, 981, 989, 996, 1002, 1008, 1015, 1022, 1022, 1022, 1022, 1022, 1022, 1022,
  1022, 1022,
];

const AXIS_STARTS = [0, 32, 64, 128, 256, 512, 1024, 2048, 4096];
const AXIS_WIDTHS = [32, 32, 64, 128, 256, 512, 1024, 2048, 4096];
const AXIS_EXPONENTS = [2, 2, 3, 4, 4, 4, 4, 3, 3];

const GAMMA_AXIS = [];
for (let s = 0; s < AXIS_STARTS.length; s++) {
  const start = AXIS_STARTS[s];
  const width = AXIS_WIDTHS[s];
  const exp = AXIS_EXPONENTS[s];
  for (let k = 1; k <= (1 << exp); k++) {
    GAMMA_AXIS.push(Math.min(8191, start + (width >> exp) * k) * 256 / (128.0 * 16383.0));
  }
}
const GAMMA_X = [0, ...GAMMA_AXIS];

const STOCK_MATRIX_Q10 = [1177, -211, 91, -54, 1267, -159, 72, -232, 1216];
const ST_MATRIX_Q10 = [1141, -205, 88, -52, 1229, -154, 70, -225, 1179];
const ST_INV_MAT = [
  [0.906955986536262, 0.14229170944804956, -0.049108739236803575],
  [0.032401430834363316, 0.8586937064647006, 0.10974343077365555],
  [-0.04766462860034485, 0.15542465164817146, 0.8923917588385485],
];

// 405 网格物理字 → 逻辑索引置换（与上游 grid_perm.py 一致）
const GRID_PERMUTATION = [
  0, 75, 1, 76, 2, 77, 3, 78, 4, 135, 195, 136, 196, 137, 197, 138, 198, 139,
  5, 79, 6, 80, 7, 81, 8, 82, 9, 140, 199, 141, 200, 142, 201, 143, 202, 144,
  10, 83, 11, 84, 12, 85, 13, 86, 14, 145, 203, 146, 204, 147, 205, 148, 206,
  149, 15, 87, 16, 88, 17, 89, 18, 90, 19, 150, 207, 151, 208, 152, 209, 153,
  210, 154, 20, 91, 21, 92, 22, 93, 23, 94, 24, 243, 293, 244, 294, 245, 295,
  246, 296, 247, 333, 373, 334, 374, 335, 375, 336, 376, 337, 248, 297, 249,
  298, 250, 299, 251, 300, 252, 338, 377, 339, 378, 340, 379, 341, 380, 342,
  253, 301, 254, 302, 255, 303, 256, 304, 257, 343, 381, 344, 382, 345, 383,
  346, 384, 347, 258, 305, 259, 306, 260, 307, 261, 308, 262, 348, 385, 349,
  386, 350, 387, 351, 388, 352, 263, 309, 264, 310, 265, 311, 266, 312, 267,
  25, 95, 26, 96, 27, 97, 28, 98, 29, 155, 211, 156, 212, 157, 213, 158, 214,
  159, 30, 99, 31, 100, 32, 101, 33, 102, 34, 160, 215, 161, 216, 162, 217,
  163, 218, 164, 35, 103, 36, 104, 37, 105, 38, 106, 39, 165, 219, 166, 220,
  167, 221, 168, 222, 169, 40, 107, 41, 108, 42, 109, 43, 110, 44, 170, 223,
  171, 224, 172, 225, 173, 226, 174, 45, 111, 46, 112, 47, 113, 48, 114, 49,
  268, 313, 269, 314, 270, 315, 271, 316, 272, 353, 389, 354, 390, 355, 391,
  356, 392, 357, 273, 317, 274, 318, 275, 319, 276, 320, 277, 358, 393, 359,
  394, 360, 395, 361, 396, 362, 278, 321, 279, 322, 280, 323, 281, 324, 282,
  363, 397, 364, 398, 365, 399, 366, 400, 367, 283, 325, 284, 326, 285, 327,
  286, 328, 287, 368, 401, 369, 402, 370, 403, 371, 404, 372, 288, 329, 289,
  330, 290, 331, 291, 332, 292, 50, 115, 51, 116, 52, 117, 53, 118, 54, 175,
  227, 176, 228, 177, 229, 178, 230, 179, 55, 119, 56, 120, 57, 121, 58, 122,
  59, 180, 231, 181, 232, 182, 233, 183, 234, 184, 60, 123, 61, 124, 62, 125,
  63, 126, 64, 185, 235, 186, 236, 187, 237, 188, 238, 189, 65, 127, 66, 128,
  67, 129, 68, 130, 69, 190, 239, 191, 240, 192, 241, 193, 242, 194, 70, 131,
  71, 132, 72, 133, 73, 134, 74,
];

const MODEL_LUMA = [19.25 / 64, 37.5 / 64, 7.25 / 64];
const M_RGB2YCC = [
  [0.299, 0.587, 0.114],
  [-0.168736, -0.331264, 0.500000],
  [0.500000, -0.418688, -0.081312],
];
const M_YCC2RGB = [
  [0.9999999999999999, -0.0000012188941886790896, 1.4019995886573404],
  [0.9999999999999999, -0.34413567816533663, -0.7141361555818124],
  [0.9999999999999998, 1.7720000660738162, 0.00000040629806304661396],
];
const COMP_A = [0.2601, 0.2539];
const COMP_K = [2.7235, 2.7382];
const COMP_SCALE = [0.7440213657667346, 0.738023062933765];

function interp(x, xp, fp) {
  const n = xp.length;
  if (x <= xp[0]) return fp[0];
  if (x >= xp[n - 1]) return fp[n - 1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xp[mid] <= x) lo = mid;
    else hi = mid;
  }
  const t = (x - xp[lo]) / (xp[hi] - xp[lo]);
  return fp[lo] + t * (fp[hi] - fp[lo]);
}

// sRGB(8bit) → camera-linear（反推 Standard 显示链）
const ST_INV_Y = [];
const ST_INV_X = [];
{
  const y = [0.0, ...STOCK_GAMMA_CAL.map((v) => v / 1023.0)];
  const x = [0.0, ...GAMMA_AXIS];
  const seen = new Map();
  for (let i = 0; i < y.length; i++) {
    if (!seen.has(y[i])) seen.set(y[i], x[i]);
  }
  const keys = Array.from(seen.keys()).sort((a, b) => a - b);
  for (const k of keys) {
    ST_INV_Y.push(k);
    ST_INV_X.push(seen.get(k));
  }
}
const SRGB_TO_LINEAR_POST = new Float64Array(256);
for (let i = 0; i < 256; i++) {
  SRGB_TO_LINEAR_POST[i] = interp(i / 255.0, ST_INV_Y, ST_INV_X);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function blendMatrix(matrix, blend, saturation) {
  const eye = [1024, 0, 0, 0, 1024, 0, 0, 0, 1024];
  const m = new Int32Array(9);
  for (let i = 0; i < 9; i++) {
    m[i] = eye[i] + (((matrix[i] - eye[i]) * blend + 512) >> 10);
  }
  const gain = 1024 + saturation * 64;
  const weights = [306, 601, 117];
  const out = new Float64Array(9);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      let acc = 0;
      for (let k = 0; k < 3; k++) {
        let mix = ((1024 - gain) * weights[k]) >> 10;
        if (row === k) mix += gain;
        acc += mix * m[k * 3 + col];
      }
      out[row * 3 + col] = ((acc + 512) >> 10) / 1024.0;
    }
  }
  return out;
}

function blendCoef(coef8, blend, saturation) {
  const out = new Float64Array(8);
  for (let i = 0; i < 8; i++) {
    const neutral = i < 4 ? 0 : 128;
    const target = coef8[i];
    let value = neutral + (((target - neutral) * blend + 512) >> 10);
    if (i >= 4) value = (value * (1024 + saturation * 48) + 512) >> 10;
    if (value > 255) value = 255;
    out[i] = value;
  }
  return out;
}

function tone10(x, low, high, floor10) {
  if (x > 1023) x = 1023;
  if (x < 0) x = 0;
  let y;
  if (x < 471) {
    y = x - ((low * ((x * (471 - x)) >> 8)) >> 4);
  } else {
    y = x + ((high * (((x - 471) * (1023 - x)) >> 8)) >> 4);
  }
  if (y < 0) y = 0;
  else if (y > 1023) y = 1023;
  const n = y * (1023 - floor10) + 511;
  return floor10 + ((n + 1 + (n >> 10)) >> 10);
}

function composeGamma10(lookGamma, blend, adjust) {
  const contrast = clamp(adjust.contrast | 0, -9, 9);
  const highlights = clamp(adjust.highlights | 0, -9, 9);
  const shadows = clamp(adjust.shadows | 0, -9, 9);
  const fade = clamp(adjust.fade | 0, 0, 9);
  const low = contrast - shadows;
  const high = contrast + highlights;
  const floor10 = fade * 18;
  const out = new Float64Array(96);
  let prev = 0;
  for (let i = 0; i < 96; i++) {
    let target = lookGamma[i] | 0;
    if (target > 1023) target = 1023;
    let x = STOCK_GAMMA10[i] + (((target - STOCK_GAMMA10[i]) * blend + 512) >> 10);
    if (x < 0) x = 0;
    let y = tone10(x, low, high, floor10);
    if (y < prev) y = prev;
    out[i] = y / 1023.0;
    prev = y;
  }
  return out;
}

function unpackGrid(words) {
  const grid = new Float64Array(405 * 3);
  for (let i = 0; i < 405; i++) {
    const w = words[GRID_PERMUTATION[i]] >>> 0;
    let a = (w >>> 16) & 0x7F;
    let b = (w >>> 8) & 0x7F;
    let c = w & 0x7F;
    if (a & 0x40) a -= 0x80;
    if (b & 0x40) b -= 0x80;
    if (c & 0x40) c -= 0x80;
    grid[i * 3] = a;
    grid[i * 3 + 1] = b;
    grid[i * 3 + 2] = c;
  }
  return grid;
}

function scaleGrid(grid, blend) {
  const out = new Float64Array(grid.length);
  for (let i = 0; i < grid.length; i++) {
    const v = grid[i];
    const mag = v < 0 ? -v : v;
    const sc = (mag * blend + 512) >> 10;
    let res = v < 0 ? -sc : sc;
    if (res < -64) res = -64;
    else if (res > 63) res = 63;
    out[i] = res;
  }
  return out;
}

const _gridOut = new Float64Array(3);

function applyGridPixel(r, g, b, grid) {
  const y = M_RGB2YCC[0][0] * r + M_RGB2YCC[0][1] * g + M_RGB2YCC[0][2] * b;
  const cb = M_RGB2YCC[1][0] * r + M_RGB2YCC[1][1] * g + M_RGB2YCC[1][2] * b;
  const cr = M_RGB2YCC[2][0] * r + M_RGB2YCC[2][1] * g + M_RGB2YCC[2][2] * b;

  const z0 = y;
  const z1 = Math.sign(cb) * Math.log1p(COMP_K[0] / COMP_A[0] * Math.abs(cb)) / COMP_K[0];
  const z2 = Math.sign(cr) * Math.log1p(COMP_K[1] / COMP_A[1] * Math.abs(cr)) / COMP_K[1];

  const u = clamp(z0, 0, 1) * 4.0;
  const v = clamp(z1 * COMP_SCALE[0] + 0.5, 0, 1) * 8.0;
  const w = clamp(z2 * COMP_SCALE[1] + 0.5, 0, 1) * 8.0;

  const i0 = Math.min(Math.floor(u), 3);
  const j0 = Math.min(Math.floor(v), 7);
  const k0 = Math.min(Math.floor(w), 7);
  const du = u - i0;
  const dv = v - j0;
  const dw = w - k0;

  let d0 = 0;
  let d1 = 0;
  let d2 = 0;
  for (let di = 0; di <= 1; di++) {
    const wi = di ? du : 1.0 - du;
    for (let dj = 0; dj <= 1; dj++) {
      const wj = dj ? dv : 1.0 - dv;
      for (let dk = 0; dk <= 1; dk++) {
        const wk = dk ? dw : 1.0 - dw;
        const weight = wi * wj * wk;
        const idx = ((((i0 + di) * 9 + (j0 + dj)) * 9 + (k0 + dk)) * 3);
        d0 += weight * grid[idx];
        d1 += weight * grid[idx + 1];
        d2 += weight * grid[idx + 2];
      }
    }
  }

  const s0 = z0 + d0 / 256.0;
  const s1 = z1 + d1 / 256.0;
  const s2 = z2 + d2 / 256.0;

  const e1 = Math.sign(s1) * (COMP_A[0] / COMP_K[0]) * Math.expm1(COMP_K[0] * Math.abs(s1));
  const e2 = Math.sign(s2) * (COMP_A[1] / COMP_K[1]) * Math.expm1(COMP_K[1] * Math.abs(s2));

  _gridOut[0] = clamp(M_YCC2RGB[0][0] * s0 + M_YCC2RGB[0][1] * e1 + M_YCC2RGB[0][2] * e2, 0, 1);
  _gridOut[1] = clamp(M_YCC2RGB[1][0] * s0 + M_YCC2RGB[1][1] * e1 + M_YCC2RGB[1][2] * e2, 0, 1);
  _gridOut[2] = clamp(M_YCC2RGB[2][0] * s0 + M_YCC2RGB[2][1] * e1 + M_YCC2RGB[2][2] * e2, 0, 1);
  return _gridOut;
}

function gammaLookup(lut, gl, v) {
  if (v >= 1) return lut[gl];
  const f = v * gl;
  const i = f | 0;
  const t = f - i;
  return lut[i] + t * (lut[i + 1] - lut[i]);
}

const GAMMA_LUT_SIZE = 4096;

export function preparePipeline(look, strength, opts) {
  const s = clamp(Number(strength), 0, 1);
  if (!look || !look.matrix || s <= 0.0001) return null;

  const blend = Math.round(s * 1024);
  const adjust = look.defaults || {};
  const saturation = clamp(adjust.saturation | 0, -9, 9);
  const mat = blendMatrix(look.matrix, blend, saturation);
  const coef = blendCoef(look.coef8, blend, saturation);
  const gamma = composeGamma10(look.gamma96, blend, adjust);

  const useGrid = (opts && opts.grid !== undefined ? opts.grid : LutConfig.preview.enableGrid) &&
    look.hasGrid && look.grid1620 && look.grid1620.length === 405;
  const grid = useGrid ? scaleGrid(unpackGrid(look.grid1620), blend) : null;

  const GL = GAMMA_LUT_SIZE;
  const gammaLut = new Float64Array(GL + 1);
  const gammaFp = new Float64Array(97);
  gammaFp[0] = 0;
  for (let i = 0; i < 96; i++) gammaFp[i + 1] = gamma[i];
  for (let i = 0; i <= GL; i++) gammaLut[i] = interp(i / GL, GAMMA_X, gammaFp);

  return {
    m00: mat[0], m01: mat[1], m02: mat[2],
    m10: mat[3], m11: mat[4], m12: mat[5],
    m20: mat[6], m21: mat[7], m22: mat[8],
    shear0: coef[0] / 256.0, shear1: coef[1] / 256.0,
    shear2: coef[2] / 256.0, shear3: coef[3] / 256.0,
    gain0: coef[4] / 128.0, gain1: coef[5] / 128.0,
    gain2: coef[6] / 128.0, gain3: coef[7] / 128.0,
    gammaLut, GL, grid,
  };
}

function writePixel(r, g, b, P, out, p) {
  const mr = P.m00 * r + P.m01 * g + P.m02 * b;
  const mg = P.m10 * r + P.m11 * g + P.m12 * b;
  const mb = P.m20 * r + P.m21 * g + P.m22 * b;

  const ar = Math.abs(mr);
  const ag = Math.abs(mg);
  const ab = Math.abs(mb);
  let gv = gammaLookup(P.gammaLut, P.GL, ar);
  r = mr < 0 ? -gv : gv;
  gv = gammaLookup(P.gammaLut, P.GL, ag);
  g = mg < 0 ? -gv : gv;
  gv = gammaLookup(P.gammaLut, P.GL, ab);
  b = mb < 0 ? -gv : gv;

  const lum = r * MODEL_LUMA[0] + g * MODEL_LUMA[1] + b * MODEL_LUMA[2];
  const rg = r - g;
  const bg = b - g;
  let cr = rg + (bg < 0 ? P.shear2 : P.shear0) * bg;
  let cb = bg + (rg < 0 ? P.shear3 : P.shear1) * rg;
  cr *= cr < 0 ? P.gain3 : P.gain1;
  cb *= cb < 0 ? P.gain2 : P.gain0;
  if (cr < -0.5) cr = -0.5; else if (cr > 0.5) cr = 0.5;
  if (cb < -0.5) cb = -0.5; else if (cb > 0.5) cb = 0.5;
  r = clamp(lum + 1.402 * cr, 0, 1);
  g = clamp(lum - 0.7141 * cr - 0.3441 * cb, 0, 1);
  b = clamp(lum + 1.772 * cb, 0, 1);

  if (P.grid) {
    const gr = applyGridPixel(r, g, b, P.grid);
    r = gr[0];
    g = gr[1];
    b = gr[2];
  }

  out[p] = Math.floor(clamp(r, 0, 1) * 255.0 + 0.5);
  out[p + 1] = Math.floor(clamp(g, 0, 1) * 255.0 + 0.5);
  out[p + 2] = Math.floor(clamp(b, 0, 1) * 255.0 + 0.5);
  out[p + 3] = 255;
}

/**
 * 对 sRGB RGBA 像素应用 Look（JPG/PNG 快速预览：先反推 camera-linear 近似）。
 */
export function renderLookPixels(src, width, height, look, strength = 1.0, opts = {}) {
  const out = new Uint8ClampedArray(src.length);
  const P = preparePipeline(look, strength, opts);
  if (!P) {
    out.set(src);
    return out;
  }
  for (let p = 0; p < src.length; p += 4) {
    const li0 = SRGB_TO_LINEAR_POST[src[p]];
    const li1 = SRGB_TO_LINEAR_POST[src[p + 1]];
    const li2 = SRGB_TO_LINEAR_POST[src[p + 2]];
    const r = ST_INV_MAT[0][0] * li0 + ST_INV_MAT[0][1] * li1 + ST_INV_MAT[0][2] * li2;
    const g = ST_INV_MAT[1][0] * li0 + ST_INV_MAT[1][1] * li1 + ST_INV_MAT[1][2] * li2;
    const b = ST_INV_MAT[2][0] * li0 + ST_INV_MAT[2][1] * li1 + ST_INV_MAT[2][2] * li2;
    writePixel(r, g, b, P, out, p);
    out[p + 3] = src[p + 3];
  }
  return out;
}

/**
 * 对预解码的 camera-linear RGB 像素应用 Look（ARW 监看图：Float32 [r,g,b,...] 0..1）。
 * strength = 0 时返回 stock 显示链渲染结果（与上游“原图”一致）。
 */
export function renderLinearPixels(linear, width, height, look, strength = 1.0, opts = {}) {
  const out = new Uint8ClampedArray(width * height * 4);
  const P = preparePipeline(look, strength, opts);
  if (!P) {
    const stockP = preparePipeline(stockLook(), 1.0, { grid: false });
    for (let i = 0, p = 0; i < linear.length; i += 3, p += 4) {
      writePixel(linear[i], linear[i + 1], linear[i + 2], stockP, out, p);
    }
    return out;
  }
  for (let i = 0, p = 0; i < linear.length; i += 3, p += 4) {
    writePixel(linear[i], linear[i + 1], linear[i + 2], P, out, p);
  }
  return out;
}

export function renderLinearAsStock(linear, width, height) {
  return renderLinearPixels(linear, width, height, stockLook(), 1.0, { grid: false });
}

export function stockLook() {
  return {
    matrix: STOCK_MATRIX_Q10,
    coef8: [-42, -86, -42, -86, 64, 64, 64, 64],
    gamma96: STOCK_GAMMA_CAL,
    gridEnabled: false,
    grid1620: [],
    hasGrid: false,
    defaults: { contrast: 0, highlights: 0, shadows: 0, saturation: 0, fade: 0, strength10: 10 },
  };
}