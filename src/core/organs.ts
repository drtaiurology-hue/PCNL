import type { Anatomy } from './anatomy';
import type { Side, Vec3, Volume } from './types';
import { sample } from './volume';

/** Thứ tự nhãn trùng với GROUPS trong scripts/export-model.py (nhãn = vị trí + 1). */
export const ORGANS = ['spleen', 'kidney_right', 'kidney_left', 'liver', 'gallbladder', 'stomach', 'small_bowel', 'colon', 'lung_right', 'lung_left', 'pancreas', 'vessels',
  'rib12_right', 'rib12_left', 'rib11_right', 'rib11_left', 'ribs', 'hip_right', 'hip_left', 'lumbar', 'spine', 'bladder', 'psoas', 'back_muscle'] as const;
export type Organ = (typeof ORGANS)[number];
export const L = Object.fromEntries(ORGANS.map((n, i) => [n, i + 1])) as Record<Organ, number>;

/** Bản đồ nhãn cơ quan, lưới 3 mm, chỉ số tăng theo trái, sau, đầu như Volume. */
export interface OrganMap { labels: Uint8Array; dims: Vec3; spacing: Vec3; origin: Vec3 }
export type Infer = (image: Float32Array, size: number) => Promise<Uint8Array>;

const MM = 3, N = 128, NORM = { lo: -1003, hi: 1548, mean: -54.69130067456359, std: 491.0235854678492 };

/** Vị trí các khối 128 lát dọc trục thân, chồng nhau ít nhất 40 %. */
export function tiles(n: number): number[] {
  if (n <= N) return [0];
  const k = Math.ceil((n - N) / (N * 0.6)) + 1;
  return Array.from({ length: k }, (_, i) => Math.round((i * (n - N)) / (k - 1)));
}

/** Nhận diện cơ quan bằng mô hình 3 mm. `infer` nhận khối 128³ đã chuẩn hóa theo hướng RAS và trả nhãn. */
export async function segmentOrgans(vol: Volume, body: Anatomy, infer: Infer, tick: (p: number) => void = () => {}): Promise<OrganMap> {
  // Khung bao thân người; bề ngang và bề dày giới hạn 384 mm quanh tâm thân.
  const g = body.grid, [mx, my, mz] = g.dims, lo = [1e9, 1e9, 0], hi = [-1, -1, mz - 1];
  for (let z = 0, i = 0; z < mz; z++) for (let y = 0; y < my; y++) for (let x = 0; x < mx; x++, i++) if (body.body[i]) { if (x < lo[0]) lo[0] = x; if (x > hi[0]) hi[0] = x; if (y < lo[1]) lo[1] = y; if (y > hi[1]) hi[1] = y; }
  if (hi[0] < 0) throw new Error('Không thấy thân người trong ảnh.');
  const dims = [0, 1, 2].map((k) => Math.max(2, Math.round(((hi[k] - lo[k] + 1) * g.spacing[k]) / MM))) as Vec3, origin = [0, 1, 2].map((k) => g.origin[k] + (lo[k] - 0.5) * g.spacing[k] + MM / 2) as Vec3;
  for (const k of [0, 1]) if (dims[k] > N) { origin[k] += Math.round((dims[k] - N) / 2) * MM; dims[k] = N; }
  const [nx, ny, nz] = dims, labels = new Uint8Array(nx * ny * nz), rank = new Uint8Array(nz).fill(255), starts = tiles(nz), px = (N - nx) >> 1, py = (N - ny) >> 1, pz = nz < N ? (N - nz) >> 1 : 0;
  const air = (NORM.lo - NORM.mean) / NORM.std;
  for (let t = 0; t < starts.length; t++) {
    const img = new Float32Array(N ** 3).fill(air), z0 = starts[t];
    for (let z = 0; z < Math.min(N, nz); z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const h = sample(vol, origin[0] + x * MM, origin[1] + y * MM, origin[2] + (z0 + z) * MM, -1003);
      img[((z + pz) * N + (N - 1 - y - py)) * N + (N - 1 - x - px)] = (Math.max(NORM.lo, Math.min(NORM.hi, h)) - NORM.mean) / NORM.std; // mô hình dùng hướng RAS: đảo x và y
    }
    tick(t / starts.length);
    const out = await infer(img, N);
    for (let z = 0; z < Math.min(N, nz); z++) {
      const far = Math.min(255, Math.abs(z + pz - (N - 1) / 2) * 2), k = z0 + z; // vùng chồng: lấy khối có tâm gần hơn
      if (far >= rank[k]) continue; rank[k] = far;
      for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) labels[(k * ny + y) * nx + x] = out[((z + pz) * N + (N - 1 - y - py)) * N + (N - 1 - x - px)];
    }
  }
  tick(1);
  const m: OrganMap = { labels, dims, spacing: [MM, MM, MM], origin };
  for (const o of ['kidney_right', 'kidney_left', 'liver', 'spleen', 'rib12_right', 'rib12_left', 'hip_right', 'hip_left', 'gallbladder'] as Organ[]) keepLargest(m, L[o]);
  return m;
}

function keepLargest(m: OrganMap, label: number) {
  const { labels: a, dims: [nx, ny, nz] } = m, sz = nx * ny, seen = new Uint8Array(a.length); let best: number[] = []; const all: number[][] = [];
  for (let s = 0; s < a.length; s++) {
    if (a[s] !== label || seen[s]) continue;
    const q = [s]; seen[s] = 1;
    for (let h = 0; h < q.length; h++) {
      const i = q[h], x = i % nx, y = ((i / nx) | 0) % ny, z = (i / sz) | 0;
      for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) {
        const X = x + d, Y = y + b, Z = z + c; if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
        const j = (Z * ny + Y) * nx + X; if (a[j] === label && !seen[j]) { seen[j] = 1; q.push(j); }
      }
    }
    all.push(q); if (q.length > best.length) best = q;
  }
  for (const q of all) if (q !== best && q.length < 0.3 * best.length) for (const i of q) a[i] = 0;
}

export const organIndex = (m: OrganMap, p: Vec3): number => {
  const x = Math.round((p[0] - m.origin[0]) / MM), y = Math.round((p[1] - m.origin[1]) / MM), z = Math.round((p[2] - m.origin[2]) / MM), d = m.dims;
  return x < 0 || y < 0 || z < 0 || x >= d[0] || y >= d[1] || z >= d[2] ? -1 : (z * d[1] + y) * d[0] + x;
};
export const organAt = (m: OrganMap, p: Vec3) => { const i = organIndex(m, p); return i < 0 ? 0 : m.labels[i]; };
export const organVolume = (m: OrganMap, o: Organ) => { let n = 0; for (const v of m.labels) if (v === L[o]) n++; return (n * MM ** 3) / 1000; };

const dilate = (a: Uint8Array, [nx, ny, nz]: Vec3, r: number) => {
  const out = new Uint8Array(a.length), b: [number, number, number][] = [], R = Math.ceil(r);
  for (let z = -R; z <= R; z++) for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (Math.hypot(x, y, z) <= r) b.push([x, y, z]);
  for (let i = 0; i < a.length; i++) if (a[i]) { const x = i % nx, y = ((i / nx) | 0) % ny, z = (i / (nx * ny)) | 0; for (const [p, q, s] of b) { const X = x + p, Y = y + q, Z = z + s; if (X >= 0 && Y >= 0 && Z >= 0 && X < nx && Y < ny && Z < nz) out[(Z * ny + Y) * nx + X] = 1; } }
  return out;
};

/**
 * Vùng thận gồm cả xoang và bể thận: bao lồi của thận trên từng lát ngang. Chỉ nới 6 mm về phía trong,
 * nơi bể thận ngoài xoang nhô ra; phía ngoài và phía trước giáp đại tràng nên không nới.
 * Trả null nếu thận quá nhỏ (dưới 30 ml) để coi là không nhận ra được.
 */
export function kidneyRegion(m: OrganMap, side: Side): { mask: Uint8Array; hull: Uint8Array; min: Vec3; max: Vec3; volume: number } | null {
  const id = side === 'R' ? L.kidney_right : L.kidney_left, [nx, ny, nz] = m.dims, hull = new Uint8Array(m.labels.length), volume = organVolume(m, side === 'R' ? 'kidney_right' : 'kidney_left');
  if (volume < 30) return null;
  for (let z = 0; z < nz; z++) {
    const p: [number, number][] = [];
    for (let y = 0; y < ny; y++) { let a = -1, b = -1; for (let x = 0; x < nx; x++) if (m.labels[(z * ny + y) * nx + x] === id) { if (a < 0) a = x; b = x; } if (a >= 0) { p.push([a, y]); if (b > a) p.push([b, y]); } }
    if (!p.length) continue;
    p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = (q: [number, number][]) => { const h: [number, number][] = []; for (const c of q) { while (h.length > 1 && (h[h.length - 1][0] - h[h.length - 2][0]) * (c[1] - h[h.length - 2][1]) - (h[h.length - 1][1] - h[h.length - 2][1]) * (c[0] - h[h.length - 2][0]) <= 0) h.pop(); h.push(c); } h.pop(); return h; };
    const h = p.length < 3 ? p : [...half(p), ...half([...p].reverse())];
    for (let y = 0; y < ny; y++) { // quét ngang đa giác lồi
      let a = Infinity, b = -Infinity;
      for (let i = 0; i < h.length; i++) { const [x0, y0] = h[i], [x1, y1] = h[(i + 1) % h.length]; if (y < Math.min(y0, y1) || y > Math.max(y0, y1)) continue; const xs = y0 === y1 ? [x0, x1] : [x0 + ((y - y0) * (x1 - x0)) / (y1 - y0)]; for (const x of xs) { a = Math.min(a, x); b = Math.max(b, x); } }
      for (let x = Math.ceil(a - 1e-6); x <= b + 1e-6; x++) hull[(z * ny + y) * nx + x] = 1;
    }
  }
  const mask = dilate(hull, m.dims, 6 / MM), s = side === 'R' ? 1 : -1, bar = new Set<number>([L.colon, L.small_bowel, L.stomach, L.lumbar, L.spine, L.psoas, L.vessels, L.back_muscle]);
  for (let z = 0; z < nz; z++) {
    let n = 0, sx = 0, sy = 0; for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) if (hull[(z * ny + y) * nx + x]) { n++; sx += x; sy += y; }
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const i = (z * ny + y) * nx + x; if (mask[i] && !hull[i] && (!n || (x - sx / n) * s < Math.abs(y - sy / n) || bar.has(m.labels[i]))) mask[i] = 0; }
  }
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mask.length; i++) if (mask[i]) { const q = [i % nx, ((i / nx) | 0) % ny, (i / (nx * ny)) | 0]; for (let k = 0; k < 3; k++) { const v = m.origin[k] + q[k] * MM; min[k] = Math.min(min[k], v); max[k] = Math.max(max[k], v); } }
  return { mask, hull, min, max, volume };
}

/** Tâm xoang thận gần điểm `near` (trong bao lồi thận nhưng không phải nhu mô), dùng ước lượng trục đài. */
export function sinusCentre(m: OrganMap, side: Side, near: Vec3, reach = 45): Vec3 | null {
  const r = kidneyRegion(m, side), id = side === 'R' ? L.kidney_right : L.kidney_left; if (!r) return null;
  const [nx, ny] = m.dims, s = [0, 0, 0]; let n = 0;
  for (let i = 0; i < r.hull.length; i++) if (r.hull[i] && m.labels[i] !== id) { const p = [i % nx, ((i / nx) | 0) % ny, (i / (nx * ny)) | 0].map((q, k) => m.origin[k] + q * MM); if (Math.hypot(p[0] - near[0], p[1] - near[1], p[2] - near[2]) <= reach) { n++; for (let k = 0; k < 3; k++) s[k] += p[k]; } }
  return n * MM ** 3 > 1500 ? (s.map((v) => v / n) as Vec3) : null;
}

export interface Found { rib12: Partial<Record<Side, Vec3>>; crest: Partial<Record<Side, Vec3>>; midline: ((z: number) => number) | null }
/** Mốc xương tự nhận ra: đầu xương sườn 12, đỉnh mào chậu, đường mỏm gai. */
export function findLandmarks(m: OrganMap): Found {
  const { labels: a, dims: [nx, ny, nz], origin: o } = m, at = (i: number): Vec3 => [o[0] + (i % nx) * MM, o[1] + (((i / nx) | 0) % ny) * MM, o[2] + ((i / (nx * ny)) | 0) * MM], out: Found = { rib12: {}, crest: {}, midline: null };
  const mid = new Float32Array(nz).fill(NaN);
  for (let z = 0; z < nz; z++) { let sx = 0, n = 0; for (let y = ny - 1, f = -1; y >= 0 && (f < 0 || f - y < 2); y--) for (let x = 0; x < nx; x++) { const v = a[(z * ny + y) * nx + x]; if (v === L.lumbar || v === L.spine) { if (f < 0) f = y; sx += x; n++; } } if (n) mid[z] = o[0] + (sx / n) * MM; }
  const smooth = Array.from(mid, (_, z) => { const w = [...mid.slice(Math.max(0, z - 8), z + 9)].filter((v) => !Number.isNaN(v)).sort((p, q) => p - q); return w.length ? w[w.length >> 1] : NaN; });
  if (smooth.some((v) => !Number.isNaN(v))) out.midline = (z) => smooth[Math.max(0, Math.min(nz - 1, Math.round((z - o[2]) / MM)))];
  for (const side of ['R', 'L'] as Side[]) {
    const s = side === 'R' ? -1 : 1, rib: Vec3[] = [], hip: Vec3[] = [], r = side === 'R' ? L.rib12_right : L.rib12_left, h = side === 'R' ? L.hip_right : L.hip_left;
    for (let i = 0; i < a.length; i++) if (a[i] === r) rib.push(at(i)); else if (a[i] === h) hip.push(at(i));
    const mean = (p: Vec3[]): Vec3 => [0, 1, 2].map((k) => p.reduce((t, q) => t + q[k], 0) / p.length) as Vec3;
    if (rib.length > 25) { const e = Math.max(...rib.map((p) => p[0] * s)); out.rib12[side] = mean(rib.filter((p) => p[0] * s > e - 4)); }
    if (hip.length > 200) { const top = Math.max(...hip.map((p) => p[2])); if (top < o[2] + (nz - 2) * MM) out.crest[side] = mean(hip.filter((p) => p[2] > top - 4)); }
  }
  return out;
}

/** Đường kim đi trên hay dưới xương sườn 12, theo điểm sườn gần đường kim nhất. */
export type RibLevel = 'below12' | 'above12' | 'above11' | 'unknown';
export function ribLevel(m: OrganMap, side: Side, entry: Vec3, target: Vec3): RibLevel {
  const { labels: a, dims: [nx, ny], origin: o } = m, d = [0, 1, 2].map((k) => target[k] - entry[k]), dd = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  const above = (label: number): boolean | null => {
    let best = Infinity, up = false, n = 0;
    for (let i = 0; i < a.length; i++) if (a[i] === label) {
      n++; const p = [o[0] + (i % nx) * MM, o[1] + (((i / nx) | 0) % ny) * MM, o[2] + ((i / (nx * ny)) | 0) * MM];
      const t = Math.max(0, Math.min(1, ((p[0] - entry[0]) * d[0] + (p[1] - entry[1]) * d[1] + (p[2] - entry[2]) * d[2]) / dd)), q = [0, 1, 2].map((k) => entry[k] + d[k] * t), e = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
      if (e < best) { best = e; up = q[2] > p[2]; }
    }
    return n < 15 ? null : up;
  };
  const r12 = above(side === 'R' ? L.rib12_right : L.rib12_left), r11 = above(side === 'R' ? L.rib11_right : L.rib11_left);
  return r11 ? 'above11' : r12 === null ? 'unknown' : r12 ? 'above12' : 'below12';
}

/** Chuyển nhãn sang lưới khác (gần nhất): 1 nơi nhãn thuộc `set`. */
export function maskOn(m: OrganMap, grid: Volume, set: number[]): Uint8Array {
  const [nx, ny, nz] = grid.dims, out = new Uint8Array(nx * ny * nz), want = new Uint8Array(256); for (const s of set) want[s] = 1;
  for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) { const j = organIndex(m, [grid.origin[0] + x * grid.spacing[0], grid.origin[1] + y * grid.spacing[1], grid.origin[2] + z * grid.spacing[2]]); if (j >= 0 && want[m.labels[j]]) out[i] = 1; }
  return out;
}

/** Trên mức này coi như thận đã ngấm thuốc cản quang (nhu mô không tiêm thuốc khoảng 25–45 HU). */
export const CONTRAST_HU = 60;
/** Đậm độ trung vị của nhu mô thận (HU); NaN nếu không thấy thận. */
export function kidneyHU(vol: Volume, m: OrganMap): number {
  const out: number[] = [], [nx, ny] = m.dims;
  for (let i = 0; i < m.labels.length; i++) if (m.labels[i] === L.kidney_right || m.labels[i] === L.kidney_left) out.push(sample(vol, m.origin[0] + (i % nx) * 3, m.origin[1] + (((i / nx) | 0) % ny) * 3, m.origin[2] + ((i / (nx * ny)) | 0) * 3));
  return out.length < 200 ? NaN : out.sort((a, b) => a - b)[out.length >> 1];
}
