import { marchingCubes, maxDiameter, type Mesh } from './mesh';
import type { Box, Vec3, Volume } from './types';
import { toIndex, toWorld } from './volume';

export interface Stone {
  id: string; voxels: Uint32Array; volume: number; maxDiameter: number; ends: [Vec3, Vec3];
  meanHU: number; refHU: number; threshold: number; centroid: Vec3; mesh: Mesh;
  /** Chạm biên vùng khoanh: thường là xương hoặc sỏi bị cắt mất. */
  touchesEdge: boolean; included: boolean;
}
export interface StoneOptions {
  /** Ngưỡng dò ban đầu (HU). */ seedHU: number; /** Đậm độ đỉnh tối thiểu (HU). */ minPeak: number;
  /** Bỏ đốm nhỏ hơn mức này (mm³). */ minVolume: number; /** Tỉ lệ đậm độ dùng làm biên từng viên. */ fraction: number;
}
export const STONE_DEFAULTS: StoneOptions = { seedHU: 130, minPeak: 200, minVolume: 5, fraction: 0.5 };
/** Bề dày tối đa của viền mờ quanh viên sỏi do hàm trải điểm (mm). */
const HALO = 1.5;

/**
 * Tách sỏi trong hộp `box`.
 * Mỗi viên có ngưỡng riêng bằng 50 % đậm độ của chính nó (Demehri 2011, doi:10.1148/radiol.10100333).
 * Đậm độ của viên lấy bằng trung bình các điểm ảnh đạt ≥ 80 % giá trị đỉnh.
 */
export function segmentStones(vol: Volume, box: Box, options: Partial<StoneOptions> = {}): Stone[] {
  const o = { ...STONE_DEFAULTS, ...options }, [nx, ny] = vol.dims, d = vol.data;
  const lo = toIndex(vol, box.min).map((v) => Math.max(0, Math.ceil(v - 1e-6))) as Vec3;
  const hi = toIndex(vol, box.max).map((v, k) => Math.min(vol.dims[k] - 1, Math.floor(v + 1e-6))) as Vec3;
  const m = hi.map((h, k) => h - lo[k] + 1) as Vec3;
  if (m.some((v) => v < 2)) return [];
  const n = m[0] * m[1] * m[2], hu = new Int16Array(n), sy = m[0], sz = m[0] * m[1];
  for (let z = 0, i = 0; z < m[2]; z++) for (let y = 0; y < m[1]; y++) { const p = lo[0] + nx * (lo[1] + y + ny * (lo[2] + z)); hu.set(d.subarray(p, p + m[0]), i); i += m[0]; }
  const near: [number, number, number][] = [], halo: [number, number, number][] = [];
  const R = vol.spacing.map((s) => Math.ceil(HALO / s));
  for (let c = -R[2]; c <= R[2]; c++) for (let b = -R[1]; b <= R[1]; b++) for (let a = -R[0]; a <= R[0]; a++) {
    if (!a && !b && !c) continue;
    if (Math.abs(a) <= 1 && Math.abs(b) <= 1 && Math.abs(c) <= 1) near.push([a, b, c]);
    if (Math.hypot(a * vol.spacing[0], b * vol.spacing[1], c * vol.spacing[2]) <= HALO) halo.push([a, b, c]);
  }
  const each = (i: number, set: [number, number, number][], fn: (j: number) => boolean | void) => {
    const x = i % sy, y = ((i / sy) | 0) % m[1], z = (i / sz) | 0;
    for (const [a, b, c] of set) { const X = x + a, Y = y + b, Z = z + c; if (X < 0 || Y < 0 || Z < 0 || X >= m[0] || Y >= m[1] || Z >= m[2]) continue; if (fn(X + Y * sy + Z * sz)) return true; }
    return false;
  };
  const vox = vol.spacing[0] * vol.spacing[1] * vol.spacing[2], comp = new Int32Array(n), own = new Int32Array(n), mark = new Int32Array(n);
  let stamp = 0, nc = 0, no = 0;
  const grow = (seed: number, id: number, thr: number) => {
    const s = ++stamp, out = [seed]; mark[seed] = s;
    for (let h = 0; h < out.length; h++) each(out[h], near, (j) => { if (mark[j] !== s && comp[j] === id && !own[j] && hu[j] >= thr) { mark[j] = s; out.push(j); } });
    return out;
  };
  const reference = (r: number[]) => {
    let mx = -Infinity; for (const i of r) if (hu[i] > mx) mx = hu[i];
    let a = 0, k = 0; for (const i of r) if (hu[i] >= 0.8 * mx) { a += hu[i]; k++; }
    return a / k;
  };
  const parts: { vox: number[]; ref: number; thr: number; edge: boolean }[] = [];
  for (let s = 0; s < n; s++) {
    if (comp[s] || hu[s] < o.seedHU) continue;
    const id = ++nc, list = [s]; comp[s] = id;
    let edge = false;
    for (let h = 0; h < list.length; h++) {
      const i = list[h], x = i % sy, y = ((i / sy) | 0) % m[1], z = (i / sz) | 0;
      if (!x || !y || !z || x === m[0] - 1 || y === m[1] - 1 || z === m[2] - 1) edge = true;
      each(i, near, (j) => { if (!comp[j] && hu[j] >= o.seedHU) { comp[j] = id; list.push(j); } });
    }
    const peaks = list.filter((i) => hu[i] >= o.minPeak).sort((a, b) => hu[b] - hu[a]);
    for (const p of peaks) {
      if (own[p] || each(p, halo, (j) => own[j] > 0)) continue; // đã gán, hoặc chỉ là viền mờ của viên bên cạnh
      const ref = reference(grow(p, id, hu[p] * o.fraction)), thr = Math.max(ref * o.fraction, o.seedHU);
      let r = grow(p, id, thr);
      // Vùng mới dính vào viên đã có thì không tách được trên CT: gộp, nhưng bỏ phần viền mờ của viên cũ.
      const touch = new Set<number>(); for (const i of r) each(i, near, (j) => { if (own[j]) touch.add(own[j]); });
      if (touch.size) {
        const core = new Set(r.filter((i) => !each(i, halo, (j) => own[j] > 0)));
        r = r.filter((i) => core.has(i) || each(i, halo, (j) => core.has(j)));
        const t = parts[Math.min(...touch) - 1];
        for (const i of r) { own[i] = Math.min(...touch); t.vox.push(i); }
        continue;
      }
      no++; for (const i of r) own[i] = no;
      parts.push({ vox: r, ref, thr, edge });
      if (edge && list.length * vox > 20000) break; // khối xương lớn: không cần tách nhỏ
    }
  }
  const stones: Stone[] = [];
  parts.forEach((p, k) => {
    const volume = p.vox.length * vox;
    if (volume < o.minVolume) return;
    let sum = 0; const c = [0, 0, 0], a = [...m], b = [0, 0, 0];
    for (const i of p.vox) { const q = [i % sy, ((i / sy) | 0) % m[1], (i / sz) | 0]; sum += hu[i]; for (let t = 0; t < 3; t++) { c[t] += q[t]; a[t] = Math.min(a[t], q[t]); b[t] = Math.max(b[t], q[t]); } }
    const g = a.map((v) => v - 2) as Vec3, w = b.map((v, t) => v - a[t] + 5) as Vec3, f = new Float32Array(w[0] * w[1] * w[2]).fill(-1);
    const at = (j: number) => (j % sy) - g[0] + w[0] * ((((j / sy) | 0) % m[1]) - g[1] + w[1] * (((j / sz) | 0) - g[2]));
    for (const i of p.vox) {
      f[at(i)] = Math.max(0, (hu[i] - p.thr) / p.thr) + 1e-3;
      each(i, near, (j) => { if (own[j] !== k + 1) f[at(j)] = Math.min(-1e-3, (hu[j] - p.thr) / p.thr); });
    }
    const world = (v: number[]) => toWorld(vol, v.map((q, t) => q + lo[t]) as Vec3);
    const mesh = marchingCubes(f, w, vol.spacing, world(g), 0), dia = maxDiameter(mesh);
    stones.push({
      id: '', volume, meanHU: sum / p.vox.length, refHU: p.ref, threshold: p.thr, centroid: world(c.map((v) => v / p.vox.length)),
      voxels: Uint32Array.from(p.vox, (i) => lo[0] + (i % sy) + nx * (lo[1] + (((i / sy) | 0) % m[1]) + ny * (lo[2] + ((i / sz) | 0)))),
      maxDiameter: dia.length, ends: [dia.a, dia.b], mesh, touchesEdge: p.edge, included: !p.edge,
    });
  });
  stones.sort((a, b) => Number(a.touchesEdge) - Number(b.touchesEdge) || b.volume - a.volume);
  let ok = 0, no2 = 0; for (const s of stones) s.id = s.touchesEdge ? `X${++no2}` : `S${++ok}`;
  return stones;
}

export const summarize = (stones: Stone[]) => {
  const s = stones.filter((x) => x.included);
  return { count: s.length, volume: s.reduce((a, b) => a + b.volume, 0), largest: s.reduce((a, b) => Math.max(a, b.maxDiameter), 0) };
};
