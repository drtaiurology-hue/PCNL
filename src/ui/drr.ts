import { CARM, carmAngles, carmView, detectorPoint, project, tableAngles, type CarmView, type Posture } from '../core/carm';
import { add, mul, sub, unit, type Side, type Vec3, type Volume } from '../core/types';
import { downsample } from '../core/volume';
import type { Mark } from './slice';

const VERT = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;
/** Cộng dồn suy giảm dọc tia từ bóng tới từng điểm của đầu thu. R,G: tổng 16 bit; B: quãng đường qua sỏi. */
const FRAG = `#version 300 es
precision highp float; precision highp sampler3D;
uniform sampler3D vol, stone; uniform vec3 src, c, du, dv, lo, size; uniform float n; out vec4 o;
void main(){
  vec3 d = c + du * (gl_FragCoord.x / n - .5) + dv * (gl_FragCoord.y / n - .5) - src; float L = length(d); d /= L;
  vec3 a = (lo - src) / d, b = (lo + size - src) / d, m = min(a, b), M = max(a, b);
  float t0 = max(max(m.x, m.y), max(m.z, 0.)), t1 = min(min(M.x, M.y), min(M.z, L)), s = 0., q = 0.;
  const float h = 1.2;
  if (t1 > t0) for (float t = t0 + h * .5; t < t1; t += h) { vec3 p = (src + d * t - lo) / size; float v = texture(vol, p).r * 3.; s += v + max(0., v - 1.12) * .6; q += texture(stone, p).r; }
  s = clamp(s * h / 700., 0., 1.) * 65535.; float g = floor(s / 256.);
  o = vec4(g / 255., (s - g * 256.) / 255., clamp(q * h / 25., 0., 1.), 1.);
}`;

/** C-arm mô phỏng: ảnh X quang dựng từ phim CT, nhìn từ đầu thu phía lưng xuống. */
export class Fluoro {
  orbital = 0; tilt = 0; inverted = false;
  private gl: WebGL2RenderingContext | null = null; private gc = document.createElement('canvas'); private loc: Record<string, WebGLUniformLocation | null> = {};
  private grid: Volume | null = null; private lo: Vec3 = [0, 0, 0]; private size: Vec3 = [1, 1, 1]; private tex: (WebGLTexture | null)[] = [null, null]; private off = document.createElement('canvas');
  view: CarmView | null = null; failed = '';
  constructor(readonly canvas: HTMLCanvasElement) {}

  private init() {
    const gl = this.gc.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false }); if (!gl) { this.failed = 'Trình duyệt này không hỗ trợ WebGL2 nên không dựng được ảnh C-arm.'; return; }
    const sh = (t: number, s: string) => { const x = gl.createShader(t)!; gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x) ?? 'shader'); return x; };
    const p = gl.createProgram()!; gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(p); gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); const a = gl.getAttribLocation(p, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    for (const u of ['vol', 'stone', 'src', 'c', 'du', 'dv', 'lo', 'size', 'n']) this.loc[u] = gl.getUniformLocation(p, u);
    gl.uniform1i(this.loc.vol, 0); gl.uniform1i(this.loc.stone, 1); this.gl = gl;
  }
  private upload(unit: number, data: Uint8Array, d: Vec3) {
    const gl = this.gl!; this.tex[unit] ??= gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_3D, this.tex[unit]); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, d[0], d[1], d[2], 0, gl.RED, gl.UNSIGNED_BYTE, data);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
  }
  get ready() { return !!this.grid; }
  clear() { this.grid = null; }
  /** `body` trên lưới thô: chỉ cộng dồn trong thân người, bỏ bàn chụp. */
  setVolume(vol: Volume, inBody: (p: Vec3) => boolean) {
    if (!this.gl) this.init(); if (!this.gl) return;
    const g = downsample(vol, 1.5), d = g.dims, u = new Uint8Array(g.data.length), col = new Uint8Array(d[0]);
    for (let z = 0, i = 0; z < d[2]; z++) for (let y = 0; y < d[1]; y++) {
      for (let x = 0; x < d[0]; x++) col[x] = x % 2 && x < d[0] - 1 ? col[x - 1] : inBody([g.origin[0] + x * g.spacing[0], g.origin[1] + y * g.spacing[1], g.origin[2] + z * g.spacing[2]]) ? 1 : 0;
      for (let x = 0; x < d[0]; x++, i++) if (col[x]) u[i] = Math.max(0, Math.min(255, ((g.data[i] + 1000) / 3000) * 255));
    }
    this.grid = g; this.lo = g.origin.map((o, k) => o - g.spacing[k] / 2) as Vec3; this.size = d.map((n, k) => n * g.spacing[k]) as Vec3;
    this.upload(0, u, d); this.setStones(vol, []);
  }
  setStones(vol: Volume, stones: Uint32Array[]) {
    if (!this.gl || !this.grid) return;
    const g = this.grid, d = g.dims, n = new Uint8Array(g.data.length), [nx, ny] = vol.dims, f = g.spacing.map((s, k) => vol.spacing[k] / s), full = 255 / Math.max(1, Math.round(1 / (f[0] * f[1] * f[2])));
    for (const v of stones) for (const p of v) { const q = [p % nx, ((p / nx) | 0) % ny, (p / (nx * ny)) | 0].map((c, k) => Math.max(0, Math.min(d[k] - 1, Math.round((vol.origin[k] + c * vol.spacing[k] - g.origin[k]) / g.spacing[k])))), i = (q[2] * d[1] + q[1]) * d[0] + q[0]; n[i] = Math.min(255, n[i] + full); }
    this.upload(1, n, d);
  }

  /** Góc ngắm dọc kim ở tư thế thân đang chọn. */
  static bullseye(axial: number, cc: number, side: Side, p: Posture) { const t = tableAngles(axial, cc, side, p); return carmAngles(t.axial, t.cc); }

  draw(o: { iso: Vec3; side: Side; posture: Posture; needle: { entry: Vec3; target: Vec3 } | null; marks: Mark[]; stones: boolean; caption: string }) {
    const cv = this.canvas, W = cv.clientWidth, H = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1); if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const g = cv.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#05100f'; g.fillRect(0, 0, W, H);
    g.font = '13px "Be Vietnam Pro", sans-serif'; g.textBaseline = 'middle';
    if (!this.gl || !this.grid) { g.fillStyle = '#d9f2ef'; g.textAlign = 'center'; g.fillText(this.failed || 'Đang dựng ảnh C-arm', W / 2, H / 2, W - 20); return; }
    const v = (this.view = carmView(this.orbital, this.tilt, o.side, o.posture, o.iso)), px = Math.min(W, H), n = Math.max(160, Math.min(640, Math.round(px * dpr))), F = CARM.field;
    const img = this.render(v, n, o.stones); if (this.off.width !== n) this.off.width = this.off.height = n; this.off.getContext('2d')!.putImageData(img, 0, 0);
    const R = px / 2 - 3, cx = W / 2, cy = H / 2, at = (p: Vec3): [number, number] => { const [a, b] = project(v, p); return [cx + (a / F) * px, cy - (b / F) * px]; };
    g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.clip(); g.imageSmoothingEnabled = true; g.drawImage(this.off, cx - px / 2, cy - px / 2, px, px);
    if (o.needle) {
      const { entry, target } = o.needle, hub = add(entry, mul(unit(sub(entry, target)), 70)), a = at(hub), e = at(entry), t = at(target);
      const seg = (p: number[], q: number[], w: number, c: string, dash: number[] = []) => { g.setLineDash(dash); g.lineWidth = w; g.strokeStyle = c; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); g.setLineDash([]); };
      seg(a, e, 5, '#0009'); seg(e, t, 4, '#0009'); seg(a, e, 3, '#ff7d5c'); seg(e, t, 2, '#ffe14d');
      g.lineWidth = 2; g.strokeStyle = '#ffe14d'; g.beginPath(); g.arc(e[0], e[1], 9, 0, 7); g.stroke();
    }
    for (const m of o.marks) { const p = at(m.p); g.lineWidth = 3.5; g.strokeStyle = '#0009'; g.beginPath(); g.arc(p[0], p[1], 5, 0, 7); g.stroke(); g.lineWidth = 2; g.strokeStyle = m.color; g.stroke(); g.font = '600 12px "Be Vietnam Pro", sans-serif'; const w = g.measureText(m.text).width, out = Math.hypot(p[0] + 11 + w - cx, p[1] - 10 - cy) > R, x = p[0] + (out ? -11 : 11); g.textAlign = out ? 'right' : 'left'; g.lineWidth = 3; g.strokeStyle = '#000a'; g.strokeText(m.text, x, p[1] - 10); g.fillStyle = m.color; g.fillText(m.text, x, p[1] - 10); }
    g.restore();
    g.strokeStyle = '#ffffff55'; g.lineWidth = 1; for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { g.beginPath(); g.moveTo(cx + a * 14, cy + b * 14); g.lineTo(cx + a * 26, cy + b * 26); g.stroke(); }
    g.fillStyle = '#d9f2ef'; g.font = '600 13px "Be Vietnam Pro", sans-serif'; g.textAlign = 'center'; const edge = (t: string, x: number, y: number) => { g.lineWidth = 3; g.strokeStyle = '#000a'; g.strokeText(t, x, y); g.fillText(t, x, y); };
    edge('Đầu', cx, cy - R + 13); edge('Chân', cx, cy + R - 13); g.textAlign = 'left'; edge('Trái', cx - R + 9, cy); g.textAlign = 'right'; edge('Phải', cx + R - 9, cy);
    g.textAlign = 'left'; g.font = '13px "Be Vietnam Pro", sans-serif'; o.caption.split('\n').forEach((t, i) => edge(t, 9, 15 + i * 18));
  }

  private render(v: CarmView, n: number, stones: boolean): ImageData {
    const gl = this.gl!, F = CARM.field; if (this.gc.width !== n) this.gc.width = this.gc.height = n; gl.viewport(0, 0, n, n);
    const u3 = (k: string, p: Vec3) => gl.uniform3f(this.loc[k], ...p); u3('src', v.source); u3('c', detectorPoint(v, 0, 0)); u3('du', mul(v.right, F)); u3('dv', mul(v.up, F)); u3('lo', this.lo); u3('size', this.size); gl.uniform1f(this.loc.n, n);
    gl.drawArrays(gl.TRIANGLES, 0, 3); const raw = new Uint8Array(n * n * 4); gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    // Làm phẳng nền chậm (như bộ tăng cường ảnh), rồi chỉnh khung sáng theo phân vị trong trường tròn.
    const s = new Float32Array(n * n); for (let i = 0; i < s.length; i++) s[i] = raw[4 * i] * 256 + raw[4 * i + 1];
    const b = box(box(s, n, Math.round(n * 0.09)), n, Math.round(n * 0.09)), val: number[] = [], r2 = (n / 2) ** 2;
    for (let i = 0; i < s.length; i++) { s[i] -= 0.72 * b[i]; const x = (i % n) - n / 2, y = ((i / n) | 0) - n / 2; if (i % 7 === 0 && x * x + y * y < r2) val.push(s[i]); }
    val.sort((p, q) => p - q); const lo = val[Math.floor(val.length * 0.01)], w = Math.max(200, val[Math.floor(val.length * 0.995)] - lo), out = new ImageData(n, n), d = out.data;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x, q = 4 * ((n - 1 - y) * n + x); let k = Math.max(0, Math.min(1, (s[i] - lo) / w)); if (!this.inverted) k = 1 - k; const c = 20 + 225 * k, t = stones ? Math.min(0.62, (raw[4 * i + 2] / 255) * 3.2) : 0;
      d[q] = c * (1 - t) + 255 * t; d[q + 1] = c * (1 - t) + 140 * t; d[q + 2] = c * (1 - t) + 40 * t; d[q + 3] = 255;
    }
    return out;
  }
}
/** Trung bình trượt hai chiều. */
function box(a: Float32Array, n: number, r: number): Float32Array {
  const t = new Float32Array(a.length), o = new Float32Array(a.length);
  const run = (f: Float32Array, g: Float32Array, st: number, base: number) => { let s = 0, c = 0; for (let i = 0; i < r && i < n; i++) { s += f[base + i * st]; c++; } for (let i = 0; i < n; i++) { if (i + r < n) { s += f[base + (i + r) * st]; c++; } if (i - r - 1 >= 0) { s -= f[base + (i - r - 1) * st]; c--; } g[base + i * st] = s / c; } };
  for (let y = 0; y < n; y++) run(a, t, 1, y * n); for (let x = 0; x < n; x++) run(t, o, n, x); return o;
}
