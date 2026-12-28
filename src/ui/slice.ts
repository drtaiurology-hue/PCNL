import type { OrganMap } from '../core/organs';
import type { Stone } from '../core/stones';
import { add, cross, dot, mul, sub, unit, type Box, type Vec3, type Volume } from '../core/types';
import { volumeMax } from '../core/volume';

export interface Labels { lo: Vec3; dims: Vec3; data: Uint8Array }
export interface Mark { p: Vec3; color: string; text: string }
export interface Overlay {
  cross: Vec3; box: Box | null; labels: Labels | null; stones: Stone[]; colors: string[]; marks: Mark[];
  needle: { entry: Vec3; target: Vec3; shifted: Vec3 | null } | null; midline: ((z: number) => number) | null;
  /** Màu từng nhãn cơ quan (null = không vẽ). */ organs?: { map: OrganMap; colors: (number[] | null)[] } | null; ruler?: [Vec3, Vec3] | null;
}
export type Plane = 'ax' | 'sa' | 'co' | 'n1' | 'n2';
interface Frame { c: Vec3; u: Vec3; v: Vec3; n: Vec3 }

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const NAMES: [Vec3, string][] = [[[1, 0, 0], 'L'], [[-1, 0, 0], 'R'], [[0, 1, 0], 'P'], [[0, -1, 0], 'A'], [[0, 0, 1], 'H'], [[0, 0, -1], 'F']];

/** Một khung nhìn cắt lát theo mặt phẳng bất kỳ. */
export class SliceView {
  plane: Plane; mmPerPx = 1; pan: [number, number] = [0, 0]; phi = 0; proneAxial = true; /** Bề dày lát MIP (mm), 0 = lát đơn. */ slab = 0;
  private img: ImageData | null = null; private off = document.createElement('canvas');
  frame: Frame = { c: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] };
  constructor(readonly canvas: HTMLCanvasElement, plane: Plane) { this.plane = plane; }

  fit(vol: Volume) {
    const m = volumeMax(vol), e = sub(m, vol.origin), w = this.canvas.clientWidth || 300, h = this.canvas.clientHeight || 300;
    const [a, b] = this.plane === 'ax' ? [e[0], e[1]] : this.plane === 'co' ? [e[0], e[2]] : this.plane === 'sa' ? [e[1], e[2]] : [180, 180];
    this.mmPerPx = Math.max(a / w, b / h) * 1.02; this.pan = [0, 0];
  }

  private place(vol: Volume, o: Overlay): Frame {
    const mid = mul(add(vol.origin, volumeMax(vol)), 0.5), x = o.cross;
    if (this.plane === 'ax') { const s = this.proneAxial ? -1 : 1; return { c: [mid[0], mid[1], x[2]], u: [s, 0, 0], v: [0, s, 0], n: [0, 0, 1] }; }
    if (this.plane === 'co') return { c: [mid[0], x[1], mid[2]], u: [1, 0, 0], v: [0, 0, -1], n: [0, 1, 0] };
    if (this.plane === 'sa') return { c: [x[0], mid[1], mid[2]], u: [0, 1, 0], v: [0, 0, -1], n: [1, 0, 0] };
    if (!o.needle) return { c: x, u: [1, 0, 0], v: [0, 0, -1], n: [0, 1, 0] };
    // Mặt phẳng chứa kim: trục dọc = chiều tiến của kim (da ở trên), xoay quanh kim một góc phi.
    const d = unit(sub(o.needle.target, o.needle.entry)), side = unit(cross(d, [0, 0, 1])), lift = cross(side, d);
    const t = ((this.phi + (this.plane === 'n2' ? 90 : 0)) * Math.PI) / 180, u = add(mul(side, Math.cos(t)), mul(lift, Math.sin(t)));
    return { c: mul(add(o.needle.entry, o.needle.target), 0.5), u, v: d, n: cross(u, d) };
  }

  toScreen(p: Vec3): [number, number, number] {
    const f = this.frame, q = sub(p, f.c), r = this.canvas;
    return [(dot(q, f.u) - this.pan[0]) / this.mmPerPx + r.clientWidth / 2, (dot(q, f.v) - this.pan[1]) / this.mmPerPx + r.clientHeight / 2, dot(q, f.n)];
  }
  toWorldPoint(x: number, y: number): Vec3 {
    const f = this.frame, a = (x - this.canvas.clientWidth / 2) * this.mmPerPx + this.pan[0], b = (y - this.canvas.clientHeight / 2) * this.mmPerPx + this.pan[1];
    return add(f.c, add(mul(f.u, a), mul(f.v, b)));
  }

  draw(vol: Volume, o: Overlay, wl: [number, number]) {
    const cv = this.canvas, W = cv.clientWidth, H = cv.clientHeight, dpr = Math.min(3, devicePixelRatio || 1);
    if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    this.frame = this.place(vol, o);
    if (!this.img || this.img.width !== W || this.img.height !== H) { this.img = new ImageData(W, H); this.off.width = W; this.off.height = H; }
    this.reslice(vol, o, wl); if (o.organs) this.tint(o.organs);
    this.off.getContext('2d')!.putImageData(this.img, 0, 0);
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.imageSmoothingEnabled = true; g.drawImage(this.off, 0, 0, W, H);
    this.overlay(g, vol, o, W, H);
  }

  /** Tô nhạt và viền từng cơ quan đã nhận diện. */
  private tint({ map, colors }: { map: OrganMap; colors: (number[] | null)[] }) {
    const { width: W, height: H, data: px } = this.img!, f = this.frame, k = this.mmPerPx, p0 = this.toWorldPoint(0.5, 0.5), row = new Uint8Array(W), prev = new Uint8Array(W), d = map.dims, u = f.u.map((v) => (v * k) / 3), v = f.v.map((q) => (q * k) / 3), b = p0.map((q, i) => (q - map.origin[i]) / 3 + 0.5);
    for (let y = 0, q = 0; y < H; y++) {
      let X = b[0] + v[0] * y, Y = b[1] + v[1] * y, Z = b[2] + v[2] * y;
      for (let x = 0; x < W; x++, q += 4, X += u[0], Y += u[1], Z += u[2]) {
        const l = X < 0 || Y < 0 || Z < 0 || X >= d[0] || Y >= d[1] || Z >= d[2] ? 0 : map.labels[((Z | 0) * d[1] + (Y | 0)) * d[0] + (X | 0)]; row[x] = l;
        const left = x ? row[x - 1] : l, up = y ? prev[x] : l, edge = l !== left || l !== up, c = colors[l] ?? (edge ? colors[left] ?? colors[up] : null); if (!c) continue;
        const a = edge ? 0.75 : 0.13; px[q] += (c[0] - px[q]) * a; px[q + 1] += (c[1] - px[q + 1]) * a; px[q + 2] += (c[2] - px[q + 2]) * a;
      }
      prev.set(row);
    }
  }

  private reslice(vol: Volume, o: Overlay, [c, w]: [number, number]) {
    const st = Math.min(...vol.spacing), m = this.slab > 0 ? Math.max(1, Math.round(this.slab / 2 / st)) : 0, dn = this.frame.n.map((v, i) => (v * st) / vol.spacing[i]);
    const { width: W, height: H, data: px } = this.img!, [nx, ny, nz] = vol.dims, d = vol.data, f = this.frame, k = this.mmPerPx, inv = vol.spacing.map((s) => 1 / s);
    const p0 = sub(this.toWorldPoint(0.5, 0.5), vol.origin).map((v, i) => v * inv[i]), du = f.u.map((v, i) => v * k * inv[i]), dv = f.v.map((v, i) => v * k * inv[i]);
    const lab = o.labels, col = o.colors.map(rgb), lo = c - w / 2, gain = 255 / w, sz = nx * ny;
    for (let y = 0, q = 0; y < H; y++) {
      let fx = p0[0] + dv[0] * y, fy = p0[1] + dv[1] * y, fz = p0[2] + dv[2] * y;
      for (let x = 0; x < W; x++, q += 4, fx += du[0], fy += du[1], fz += du[2]) {
        let r = 0, gg = 0, b = 0;
        if (fx >= 0 && fy >= 0 && fz >= 0 && fx <= nx - 1 && fy <= ny - 1 && fz <= nz - 1) {
          const x0 = Math.min(fx | 0, nx - 2), y0 = Math.min(fy | 0, ny - 2), z0 = Math.min(fz | 0, nz - 2), a = fx - x0, e = fy - y0, t = fz - z0, i = x0 + nx * (y0 + ny * z0);
          const h0 = (d[i] * (1 - a) + d[i + 1] * a) * (1 - e) + (d[i + nx] * (1 - a) + d[i + nx + 1] * a) * e;
          const h1 = t < 1e-3 ? h0 : (d[i + sz] * (1 - a) + d[i + sz + 1] * a) * (1 - e) + (d[i + sz + nx] * (1 - a) + d[i + sz + nx + 1] * a) * e;
          let h = h0 * (1 - t) + h1 * t;
          for (let q = -m; q <= m; q++) if (q) { const X = Math.round(fx + q * dn[0]), Y = Math.round(fy + q * dn[1]), Z = Math.round(fz + q * dn[2]); if (X >= 0 && Y >= 0 && Z >= 0 && X < nx && Y < ny && Z < nz) { const e2 = d[X + nx * (Y + ny * Z)]; if (e2 > h) h = e2; } }
          r = gg = b = Math.max(0, Math.min(255, (h - lo) * gain));
          if (lab) {
            const lx = Math.round(fx) - lab.lo[0], ly = Math.round(fy) - lab.lo[1], lz = Math.round(fz) - lab.lo[2];
            if (lx >= 0 && ly >= 0 && lz >= 0 && lx < lab.dims[0] && ly < lab.dims[1] && lz < lab.dims[2]) {
              const m = lab.data[lx + lab.dims[0] * (ly + lab.dims[1] * lz)];
              if (m) { const s = col[m - 1]; r = r * 0.35 + s[0] * 0.65; gg = gg * 0.35 + s[1] * 0.65; b = b * 0.35 + s[2] * 0.65; }
            }
          }
        }
        px[q] = r; px[q + 1] = gg; px[q + 2] = b; px[q + 3] = 255;
      }
    }
  }

  private overlay(g: CanvasRenderingContext2D, vol: Volume, o: Overlay, W: number, H: number) {
    const f = this.frame, line = (a: Vec3 | number[], b: Vec3 | number[]) => { g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); };
    g.lineWidth = 1; g.font = '600 12px "Be Vietnam Pro", sans-serif'; g.textBaseline = 'middle';
    const [cx, cy] = this.toScreen(o.cross);
    g.strokeStyle = 'rgba(150,220,215,.55)';
    line([0, cy], [cx - 9, cy]); line([cx + 9, cy], [W, cy]); line([cx, 0], [cx, cy - 9]); line([cx, cy + 9], [cx, H]);
    if (o.midline && this.plane === 'ax') { const m = o.midline(o.cross[2]); if (Number.isFinite(m)) { g.setLineDash([2, 5]); g.strokeStyle = '#ffffff99'; const x = this.toScreen([m, 0, 0])[0]; line([x, 0], [x, H]); g.setLineDash([]); } }
    if (o.box && this.plane.length === 2 && !this.plane.startsWith('n')) {
      const r = this.boxRect(o.box), out = this.plane === 'ax' ? o.cross[2] < o.box.min[2] || o.cross[2] > o.box.max[2] : this.plane === 'co' ? o.cross[1] < o.box.min[1] || o.cross[1] > o.box.max[1] : o.cross[0] < o.box.min[0] || o.cross[0] > o.box.max[0];
      g.strokeStyle = out ? 'rgba(120,235,190,.3)' : '#78ebbe'; g.setLineDash(out ? [4, 4] : []); g.strokeRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0); g.setLineDash([]);
      if (!out) { g.fillStyle = '#78ebbe'; for (const [x, y] of [[r.x0, (r.y0 + r.y1) / 2], [r.x1, (r.y0 + r.y1) / 2], [(r.x0 + r.x1) / 2, r.y0], [(r.x0 + r.x1) / 2, r.y1]]) g.fillRect(x - 3.5, y - 3.5, 7, 7); }
    }
    if (o.needle) {
      const { entry, target, shifted } = o.needle, a = this.toScreen(entry), b = this.toScreen(target), inPlane = this.plane.startsWith('n');
      g.lineWidth = inPlane ? 1.75 : 1.5; g.strokeStyle = inPlane ? '#ffe14d' : 'rgba(255,225,77,.75)';
      const out = add(entry, mul(unit(sub(entry, target)), 25)); if (!inPlane) g.setLineDash([6, 4]);
      line(this.toScreen(out), b); g.setLineDash([]);
      if (inPlane) { // vạch mỗi 10 mm tính từ da, hành lang ống nong 10 mm
        const d = unit(sub(target, entry)), L = Math.hypot(...sub(target, entry));
        for (let t = 10; t < L; t += 10) { const p = this.toScreen(add(entry, mul(d, t))), h = t % 50 ? 4 : 8; line([p[0] - h, p[1]], [p[0] + h, p[1]]); if (t % 50 === 0) { g.fillStyle = '#ffe14d'; g.textAlign = 'left'; g.fillText(`${t}`, p[0] + 12, p[1]); } }
        g.setLineDash([3, 4]); g.lineWidth = 1; g.strokeStyle = 'rgba(255,225,77,.6)'; const r = 5 / this.mmPerPx; for (const s of [-r, r]) line([a[0] + s, a[1]], [b[0] + s, b[1]]); g.setLineDash([]);
      }
      this.dot(g, a, '#ffe14d', 'Da', Math.abs(a[2]) < 4);
      if (shifted) { const s = this.toScreen(shifted); g.setLineDash([3, 3]); g.strokeStyle = '#ff9ad5'; g.lineWidth = 1.5; g.beginPath(); g.arc(s[0], s[1], 7, 0, 7); g.stroke(); g.setLineDash([]); }
    }
    for (const m of o.marks) { const s = this.toScreen(m.p); this.dot(g, s, m.color, m.text, Math.abs(s[2]) < 4); }
    if (o.ruler) { const [p, q] = o.ruler, a = this.toScreen(p), b = this.toScreen(q); if (Math.abs(a[2]) < 3 && Math.abs(b[2]) < 3) {
      g.lineWidth = 3.5; g.strokeStyle = '#000a'; line(a, b); g.lineWidth = 1.75; g.strokeStyle = '#fff'; line(a, b); for (const e of [a, b]) { g.beginPath(); g.arc(e[0], e[1], 3, 0, 7); g.fillStyle = '#fff'; g.fill(); }
      const t = `${Math.hypot(...sub(p, q)).toFixed(1).replace('.', ',')} mm`, x = (a[0] + b[0]) / 2 + 10, y = (a[1] + b[1]) / 2 - 10; g.textAlign = 'left'; g.font = '600 14px "Be Vietnam Pro", sans-serif'; g.lineWidth = 4; g.strokeStyle = '#000c'; g.strokeText(t, x, y); g.fillStyle = '#fff'; g.fillText(t, x, y); } }
    // Chữ chỉ hướng cơ thể
    const name = (v: Vec3) => NAMES.map(([d, n]) => [dot(d, v), n] as const).filter(([k]) => k > 0.38).sort((a, b) => b[0] - a[0]).slice(0, 2).map((e) => e[1]).join('');
    g.fillStyle = '#d9f2ef'; g.font = '600 13px "Be Vietnam Pro", sans-serif';
    g.textAlign = 'left'; g.fillText(name(mul(f.u, -1)), 7, H / 2); g.textAlign = 'right'; g.fillText(name(f.u), W - 7, H / 2);
    g.textAlign = 'center'; g.fillText(name(mul(f.v, -1)), W / 2, 14); g.fillText(name(f.v), W / 2, H - 13);
    const bar = [10, 20, 50, 100].find((m) => m / this.mmPerPx > 45) ?? 100, bw = bar / this.mmPerPx;
    g.strokeStyle = '#d9f2ef'; g.lineWidth = 1.5; line([W - 12 - bw, H - 12], [W - 12, H - 12]); g.textAlign = 'right'; g.font = '12px "Be Vietnam Pro", sans-serif'; g.fillText(`${bar / 10} cm`, W - 12, H - 23);
  }

  private dot(g: CanvasRenderingContext2D, s: number[], color: string, text: string, solid: boolean) {
    g.globalAlpha = solid ? 1 : 0.4; g.lineWidth = 2; g.strokeStyle = color; g.beginPath(); g.arc(s[0], s[1], 5, 0, 7); g.stroke();
    if (solid) { g.fillStyle = color; g.beginPath(); g.arc(s[0], s[1], 1.7, 0, 7); g.fill(); g.textAlign = 'left'; g.font = '600 12px "Be Vietnam Pro", sans-serif'; g.lineWidth = 3; g.strokeStyle = '#000a'; g.strokeText(text, s[0] + 9, s[1] - 9); g.fillText(text, s[0] + 9, s[1] - 9); }
    g.globalAlpha = 1;
  }

  boxRect(b: Box) {
    const a = this.toScreen(b.min), c = this.toScreen(b.max);
    return { x0: Math.min(a[0], c[0]), x1: Math.max(a[0], c[0]), y0: Math.min(a[1], c[1]), y1: Math.max(a[1], c[1]) };
  }
  /** Cạnh vùng khoanh gần con trỏ: trục cơ thể và phía min/max. */
  hitEdge(b: Box, x: number, y: number): { axis: number; end: 'min' | 'max' }[] {
    if (this.plane.startsWith('n')) return [];
    const r = this.boxRect(b), T = 9, hits: { axis: number; end: 'min' | 'max' }[] = [], ax = (v: Vec3) => v.findIndex((c) => Math.abs(c) > 0.5);
    if (x < r.x0 - T || x > r.x1 + T || y < r.y0 - T || y > r.y1 + T) return [];
    const put = (v: Vec3, high: boolean) => { const k = ax(v); hits.push({ axis: k, end: v[k] > 0 === high ? 'max' : 'min' }); };
    if (Math.abs(x - r.x0) < T) put(this.frame.u, false); else if (Math.abs(x - r.x1) < T) put(this.frame.u, true);
    if (Math.abs(y - r.y0) < T) put(this.frame.v, false); else if (Math.abs(y - r.y1) < T) put(this.frame.v, true);
    return hits;
  }
}
