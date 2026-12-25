// WebGL2 4K 预览渲染器：与 renderer.js 的 camera-linear 管线逐公式对齐。
// 输入必须是 ZVCRAW01（int16 LE 线性 RGB，值 = linear * 16383），输出 8bit 画布。
// 仅使用 WebGL2 核心能力（RGB16UI 纹理、R32F LUT、3D 网格纹理），不依赖扩展。
import { preparePipeline, stockLook } from './renderer.js';
import { decodeZvcRawSamples } from './monitor.js';

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

uniform usampler2D uSrc;
uniform sampler2D uGamma;
uniform highp sampler3D uGrid;
uniform ivec2 uSrcSize;
uniform int uGL;
uniform int uUseGrid;
uniform mat3 uM;
uniform vec4 uShear;  // shear0, shear1, shear2, shear3
uniform vec4 uGain;   // gain0, gain1, gain2, gain3
out vec4 outColor;

float sgn(float v) { return v < 0.0 ? -1.0 : (v > 0.0 ? 1.0 : 0.0); }

float signed16(uint v) {
  return v >= 32768u ? float(int(v) - 65536) : float(v);
}

float gammaLookup(float v) {
  if (v >= 1.0) return texelFetch(uGamma, ivec2(uGL, 0), 0).r;
  float f = clamp(v, 0.0, 1.0) * float(uGL);
  int i = int(floor(f));
  float t = f - float(i);
  float y0 = texelFetch(uGamma, ivec2(i, 0), 0).r;
  float y1 = texelFetch(uGamma, ivec2(min(i + 1, uGL), 0), 0).r;
  return y0 + t * (y1 - y0);
}

vec3 applyGrid(vec3 col) {
  float y  = 0.299 * col.r + 0.587 * col.g + 0.114 * col.b;
  float cb = -0.168736 * col.r - 0.331264 * col.g + 0.500000 * col.b;
  float cr = 0.500000 * col.r - 0.418688 * col.g - 0.081312 * col.b;

  float z0 = y;
  float z1 = sgn(cb) * log(1.0 + (2.7235 / 0.2601) * abs(cb)) / 2.7235;
  float z2 = sgn(cr) * log(1.0 + (2.7382 / 0.2539) * abs(cr)) / 2.7382;

  float u = clamp(z0, 0.0, 1.0) * 4.0;
  float v = clamp(z1 * 0.7440213657667346 + 0.5, 0.0, 1.0) * 8.0;
  float w = clamp(z2 * 0.738023062933765 + 0.5, 0.0, 1.0) * 8.0;

  int i0 = min(int(floor(u)), 3);
  int j0 = min(int(floor(v)), 7);
  int k0 = min(int(floor(w)), 7);
  float du = u - float(i0);
  float dv = v - float(j0);
  float dw = w - float(k0);

  vec3 d = vec3(0.0);
  for (int di = 0; di <= 1; di++) {
    float wi = di == 1 ? du : 1.0 - du;
    for (int dj = 0; dj <= 1; dj++) {
      float wj = dj == 1 ? dv : 1.0 - dv;
      for (int dk = 0; dk <= 1; dk++) {
        float wk = dk == 1 ? dw : 1.0 - dw;
        vec3 g = texelFetch(uGrid, ivec3(k0 + dk, j0 + dj, i0 + di), 0).rgb;
        d += (wi * wj * wk) * g;
      }
    }
  }

  float s0 = z0 + d.r / 256.0;
  float s1 = z1 + d.g / 256.0;
  float s2 = z2 + d.b / 256.0;

  float e1 = sgn(s1) * (0.2601 / 2.7235) * (exp(2.7235 * abs(s1)) - 1.0);
  float e2 = sgn(s2) * (0.2539 / 2.7382) * (exp(2.7382 * abs(s2)) - 1.0);

  return clamp(vec3(
    s0 + e1 * (-0.0000012188941886790896) + e2 * 1.4019995886573404,
    s0 + e1 * (-0.34413567816533663) + e2 * (-0.7141361555818124),
    s0 + e1 * 1.7720000660738162 + e2 * 0.00000040629806304661396
  ), 0.0, 1.0);
}

void main() {
  int px = int(gl_FragCoord.x);
  int py = int(gl_FragCoord.y);
  uvec3 su = texelFetch(uSrc, ivec2(px, uSrcSize.y - 1 - py), 0).rgb;
  vec3 lin = vec3(signed16(su.r), signed16(su.g), signed16(su.b)) / 16383.0;

  vec3 m = uM * lin;
  vec3 absm = abs(m);
  float gr = gammaLookup(absm.r);
  float gg = gammaLookup(absm.g);
  float gb = gammaLookup(absm.b);
  float r = m.r < 0.0 ? -gr : gr;
  float g = m.g < 0.0 ? -gg : gg;
  float b = m.b < 0.0 ? -gb : gb;

  float lum = r * (19.25 / 64.0) + g * (37.5 / 64.0) + b * (7.25 / 64.0);
  float rg = r - g;
  float bg = b - g;
  float cr = rg + (bg < 0.0 ? uShear.z : uShear.x) * bg;
  float cb = bg + (rg < 0.0 ? uShear.w : uShear.y) * rg;
  cr *= cr < 0.0 ? uGain.w : uGain.y;
  cb *= cb < 0.0 ? uGain.z : uGain.x;
  cr = clamp(cr, -0.5, 0.5);
  cb = clamp(cb, -0.5, 0.5);
  r = clamp(lum + 1.402 * cr, 0.0, 1.0);
  g = clamp(lum - 0.7141 * cr - 0.3441 * cb, 0.0, 1.0);
  b = clamp(lum + 1.772 * cb, 0.0, 1.0);

  if (uUseGrid == 1) {
    vec3 grgb = applyGrid(vec3(r, g, b));
    r = grgb.r; g = grgb.g; b = grgb.b;
  }

  outColor = vec4(
    floor(clamp(r, 0.0, 1.0) * 255.0 + 0.5) / 255.0,
    floor(clamp(g, 0.0, 1.0) * 255.0 + 0.5) / 255.0,
    floor(clamp(b, 0.0, 1.0) * 255.0 + 0.5) / 255.0,
    1.0
  );
}
`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) || 'shader compile failed';
    gl.deleteShader(sh);
    throw new Error(log);
  }
  return sh;
}

export function parseZvcRaw(buffer) {
  const bytes = new Uint8Array(buffer);
  const dv = new DataView(buffer);
  let magic = '';
  for (let i = 0; i < 8 && i < bytes.length; i++) magic += String.fromCharCode(bytes[i]);
  if (magic !== 'ZVCRAW01') throw new Error('监看图格式不是 ZVCRAW01');
  if (bytes.length < 20) throw new Error('监看图头部不完整');
  const width = dv.getUint32(8, true);
  const height = dv.getUint32(12, true);
  const flags = dv.getUint32(16, true);
  if (flags !== 0 && flags !== 1) throw new Error(`不支持的监看图格式 flags=${flags}`);
  const count = width * height * 3;
  const expected = 20 + count * 2;
  if (bytes.length < expected) throw new Error(`监看图数据不完整（${bytes.length}/${expected}）`);
  return { width, height, flags, pixels: decodeZvcRawSamples(buffer, flags, count) };
}

export class WebGLLinearRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    if (!this.gl) throw new Error('WebGL2 不可用');
    const gl = this.gl;
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.srcSize = null;
    this._initProgram();
    this._initQuad();
    this._initGammaTexture();
    this._initGridTexture();
    this._srcTex = null;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  }

  _initProgram() {
    const gl = this.gl;
    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(prog) || 'shader link failed');
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    this.prog = prog;
    this.loc = {
      aPos: gl.getAttribLocation(prog, 'aPos'),
      uSrc: gl.getUniformLocation(prog, 'uSrc'),
      uGamma: gl.getUniformLocation(prog, 'uGamma'),
      uGrid: gl.getUniformLocation(prog, 'uGrid'),
      uSrcSize: gl.getUniformLocation(prog, 'uSrcSize'),
      uGL: gl.getUniformLocation(prog, 'uGL'),
      uUseGrid: gl.getUniformLocation(prog, 'uUseGrid'),
      uM: gl.getUniformLocation(prog, 'uM'),
      uShear: gl.getUniformLocation(prog, 'uShear'),
      uGain: gl.getUniformLocation(prog, 'uGain'),
    };
  }

  _initQuad() {
    const gl = this.gl;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(this.loc.aPos);
    gl.vertexAttribPointer(this.loc.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this._quadBuf = buf;
  }

  _initGammaTexture() {
    const gl = this.gl;
    this._gammaTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this._gammaTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  _initGridTexture() {
    const gl = this.gl;
    this._gridTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, this._gridTex);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
  }

  /** 上传 ZVCRAW01 线性源，返回 {width,height}。上传后 JS 侧缓冲可由调用方释放。 */
  uploadLinear(buffer) {
    const gl = this.gl;
    const raw = parseZvcRaw(buffer);
    if (raw.width > this.maxTex || raw.height > this.maxTex) {
      throw new Error(`分辨率超过 GPU 上限（${raw.width}×${raw.height} > ${this.maxTex}）`);
    }
    if (this._srcTex) gl.deleteTexture(this._srcTex);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D, 0, gl.RGB16UI, raw.width, raw.height, 0,
      gl.RGB_INTEGER, gl.UNSIGNED_SHORT, raw.pixels,
    );
    const err = gl.getError();
    if (err !== gl.NO_ERROR) throw new Error(`线性监看图上传失败（GL 0x${err.toString(16)}）`);
    this._srcTex = tex;
    this.srcSize = { width: raw.width, height: raw.height };
    this.canvas.width = raw.width;
    this.canvas.height = raw.height;
    return this.srcSize;
  }

  render(look, strength = 1.0, opts = {}) {
    if (!this._srcTex || !this.srcSize) return false;
    const gl = this.gl;
    const compare = !!opts.compare;
    let P;
    if (compare || !look || Number(strength) <= 0.0001) {
      P = preparePipeline(stockLook(), 1.0, { grid: false });
    } else {
      P = preparePipeline(look, strength, opts);
    }
    if (!P) P = preparePipeline(stockLook(), 1.0, { grid: false });

    gl.viewport(0, 0, this.srcSize.width, this.srcSize.height);
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this._srcTex);
    gl.uniform1i(this.loc.uSrc, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this._gammaTex);
    gl.texImage2D(
      gl.TEXTURE_2D, 0, gl.R32F, P.GL + 1, 1, 0,
      gl.RED, gl.FLOAT, new Float32Array(P.gammaLut),
    );
    gl.uniform1i(this.loc.uGamma, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, this._gridTex);
    const useGrid = !!(P.grid && !compare);
    if (useGrid) {
      gl.texImage3D(
        gl.TEXTURE_3D, 0, gl.RGB32F, 9, 9, 5, 0,
        gl.RGB, gl.FLOAT, new Float32Array(P.grid),
      );
    }
    gl.uniform1i(this.loc.uGrid, 2);
    gl.uniform1i(this.loc.uUseGrid, useGrid ? 1 : 0);

    gl.uniform2i(this.loc.uSrcSize, this.srcSize.width, this.srcSize.height);
    gl.uniform1i(this.loc.uGL, P.GL);
    // mat3 列主序：[m00,m10,m20, m01,m11,m21, m02,m12,m22]
    gl.uniformMatrix3fv(this.loc.uM, false, new Float32Array([
      P.m00, P.m10, P.m20,
      P.m01, P.m11, P.m21,
      P.m02, P.m12, P.m22,
    ]));
    gl.uniform4f(this.loc.uShear, P.shear0, P.shear1, P.shear2, P.shear3);
    gl.uniform4f(this.loc.uGain, P.gain0, P.gain1, P.gain2, P.gain3);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    return true;
  }

  dispose() {
    const gl = this.gl;
    if (!gl) return;
    if (this._srcTex) gl.deleteTexture(this._srcTex);
    if (this._gammaTex) gl.deleteTexture(this._gammaTex);
    if (this._gridTex) gl.deleteTexture(this._gridTex);
    if (this._quadBuf) gl.deleteBuffer(this._quadBuf);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.prog) gl.deleteProgram(this.prog);
    this._srcTex = null;
  }
}