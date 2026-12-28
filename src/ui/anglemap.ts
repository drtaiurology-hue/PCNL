import { MAP_RANGE, type AngleMap, type NeedlePath, type Reason } from '../core/path';

export const REASON: Record<Reason, string> = { bone: 'Xương', lung: 'Phổi', gas: 'Ruột', liver: 'Gan', spleen: 'Lách', other: 'Tạng khác', depth: 'Quá sâu', outside: 'Ngoài phim' };
const TOL = 15; // dung sai ứng với màu đậm nhất

/** Bản đồ góc: mỗi ô một hướng kim. Màu càng đậm thì tay càng được phép lệch nhiều; ô xám là hướng bị loại. */
export class AngleMapView {
  map: AngleMap | null = null; paths: NeedlePath[] = []; at: { axial: number; cc: number } | null = null; limits = { axMin: 0, axMax: 90, ccMax: 50 };
  onpick: (axial: number, cc: number) => void = () => {}; describe: (cell: AngleMap['cells'][number], axial: number, cc: number) => string[] = () => [];
  private hover = -1; private box = { x: 0, y: 0, w: 1, h: 1 };
  constructor(readonly canvas: HTMLCanvasElement, readonly tip: HTMLElement) {
    const go = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(), i = this.cell(e.clientX - r.left, e.clientY - r.top); if (i !== this.hover) { this.hover = i; this.draw(); this.show(); } return i; };
    canvas.addEventListener('pointermove', (e) => { const i = go(e); if (e.buttons & 1 && i >= 0) this.pick(i); });
    canvas.addEventListener('pointerdown', (e) => { const i = go(e); if (i >= 0) { canvas.setPointerCapture(e.pointerId); this.pick(i); } });
    canvas.addEventListener('pointerleave', () => { this.hover = -1; this.draw(); this.show(); });
    canvas.addEventListener('keydown', (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!d || !this.at) return; e.preventDefault(); this.onpick(Math.max(MAP_RANGE.axial[0], Math.min(MAP_RANGE.axial[1], this.at.axial + d[0])), Math.max(MAP_RANGE.cc[0], Math.min(MAP_RANGE.cc[1], this.at.cc + d[1]))); });
  }
  private pick(i: number) { const n = this.map!.axial.length; this.onpick(this.map!.axial[i % n], this.map!.cc[(i / n) | 0]); }
  private cell(x: number, y: number) { if (!this.map) return -1; const b = this.box, nx = this.map.axial.length, ny = this.map.cc.length, i = Math.floor(((x - b.x) / b.w) * nx), j = Math.floor(((b.y + b.h - y) / b.h) * ny); return i < 0 || j < 0 || i >= nx || j >= ny ? -1 : j * nx + i; }
  private show() {
    if (this.hover < 0 || !this.map) { this.tip.hidden = true; return; }
    const n = this.map.axial.length, c = this.map.cells[this.hover], t = this.describe(c, this.map.axial[this.hover % n], this.map.cc[(this.hover / n) | 0]);
    this.tip.replaceChildren(...t.map((s, i) => { const e = document.createElement(i ? 'span' : 'b'); e.textContent = s; return e; })); this.tip.hidden = false;
    const b = this.box, x = b.x + (((this.hover % n) + 0.5) / n) * b.w; this.tip.style.left = `${Math.min(this.canvas.clientWidth - this.tip.offsetWidth, Math.max(0, x - this.tip.offsetWidth / 2))}px`;
    const y = b.y + b.h - ((((this.hover / n) | 0) + 0.5) / this.map.cc.length) * b.h; this.tip.style.top = `${y > 90 ? y - this.tip.offsetHeight - 12 : y + 16}px`;
  }
  draw() {
    const cv = this.canvas, W = cv.clientWidth, H = cv.clientHeight, dpr = Math.min(3, devicePixelRatio || 1); if (!W || !H) return;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); const g = cv.getContext('2d')!; g.scale(dpr, dpr); if (!this.map) return;
    const css = getComputedStyle(cv), col = (n: string) => css.getPropertyValue(n).trim(), nx = this.map.axial.length, ny = this.map.cc.length, b = (this.box = { x: 34, y: 6, w: W - 40, h: H - 46 }), cw = b.w / nx, ch = b.h / ny;
    const ramp = [1, 2, 3, 4, 5].map((i) => col(`--ramp${i}`)), px = (i: number) => b.x + i * cw, py = (j: number) => b.y + b.h - (j + 1) * ch, grey = [col('--block'), col('--block2')];
    this.map.cells.forEach((c, k) => { const i = k % nx, j = (k / nx) | 0; g.fillStyle = c.ok ? ramp[Math.min(4, Math.floor((c.tolerance / TOL) * 5))] : grey[c.reason === 'outside' || c.reason === 'depth' ? 1 : 0]; g.fillRect(Math.floor(px(i) * dpr) / dpr, Math.floor(py(j) * dpr) / dpr, Math.ceil(cw * dpr) / dpr, Math.ceil(ch * dpr) / dpr); });
    // Tên vật cản đặt ở điểm sâu nhất của từng vùng.
    g.font = '600 12px "Be Vietnam Pro", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const r of Object.keys(REASON) as Reason[]) {
      const q = this.map.cells.map((c, k) => (!c.ok && c.reason === r ? k : -1)).filter((k) => k >= 0); if (q.length < 70) continue; const is = new Set(q); let best = -1, at = 0;
      for (const k of q) { let d = 1; const has = (x: number, y: number) => x >= 0 && y >= 0 && x < nx && y < ny && is.has(y * nx + x), x = k % nx, y = (k / nx) | 0; while (d < 9 && has(x - d, y) && has(x + d, y) && has(x, y - d) && has(x, y + d)) d++; const room = Math.min(x, nx - 1 - x) * cw < g.measureText(REASON[r]).width / 2 + 3 ? 0 : d; if (room > best) { best = room; at = k; } }
      if (best > 0) { g.fillStyle = col('--ink'); g.fillText(REASON[r], px(at % nx) + cw / 2, py((at / nx) | 0) + ch / 2); }
    }
    const X = (a: number) => b.x + ((a - MAP_RANGE.axial[0]) / MAP_RANGE.step + 0.5) * cw, Y = (c: number) => b.y + b.h - ((c - MAP_RANGE.cc[0]) / MAP_RANGE.step + 0.5) * ch, l = this.limits;
    g.strokeStyle = col('--ink'); g.lineWidth = 1; g.strokeRect(X(l.axMin) - cw / 2, Y(l.ccMax) - ch / 2, X(l.axMax) - X(l.axMin) + cw, Y(-l.ccMax) - Y(l.ccMax) + ch);
    g.fillStyle = col('--ink2'); g.font = '12px "Be Vietnam Pro", sans-serif'; for (const a of [0, 30, 60, 90]) g.fillText(`${a}°`, X(a), b.y + b.h + 11); g.textAlign = 'right'; for (const c of [-40, -20, 0, 20, 40]) g.fillText(`${c < 0 ? '−' : ''}${Math.abs(c)}°`, b.x - 5, Y(c));
    g.textAlign = 'left'; g.fillText('Góc ngang →', b.x, b.y + b.h + 30); g.textAlign = 'right'; g.fillText('↑ hướng lên đầu', b.x + b.w, b.y + b.h + 30);
    const ring = (x: number, y: number, r: number, w: number) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.lineWidth = w + 2.5; g.strokeStyle = col('--sheet'); g.stroke(); g.lineWidth = w; g.strokeStyle = col('--ink'); g.stroke(); };
    this.paths.forEach((p, i) => { const x = X(p.axial), y = Y(p.cc); g.beginPath(); g.arc(x, y, 8, 0, 7); g.fillStyle = col('--sheet'); g.fill(); g.lineWidth = 1; g.strokeStyle = col('--ink'); g.stroke(); g.fillStyle = col('--ink'); g.textAlign = 'center'; g.font = '600 11px "Be Vietnam Pro", sans-serif'; g.fillText(String(i + 1), x, y + 0.5); });
    if (this.at) ring(X(Math.max(MAP_RANGE.axial[0], Math.min(MAP_RANGE.axial[1], this.at.axial))), Y(this.at.cc), 11, 2);
    if (this.hover >= 0) { g.lineWidth = 1.5; g.strokeStyle = col('--ink'); g.strokeRect(px(this.hover % nx), py((this.hover / nx) | 0), cw, ch); }
  }
}
