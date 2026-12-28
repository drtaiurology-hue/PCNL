import { marchingCubes, maxDiameter, maxWidth, type Mesh } from './mesh';
import { kidneyRegion, L, organIndex, type OrganMap } from './organs';
import type { Box, Side, Vec3, Volume } from './types';
import { toIndex, toWorld } from './volume';

export interface Stone {
  id: string; voxels: Uint32Array; volume: number; maxDiameter: number; /** Bề rộng lớn nhất vuông góc với trục dài (mm). */ width: number; ends: [Vec3, Vec3];
  meanHU: number; refHU: number; threshold: number; centroid: Vec3; mesh: Mesh;
  /** Chạm biên vùng khoanh: thường là xương hoặc sỏi bị cắt mất. */
  touchesEdge: boolean;
  /** Sát khí ruột (≤ 5 mm): thường là chất trong lòng đại tràng. */
  nearGas: boolean;
  /** Nhô ra khỏi thận ở phía ngoài, trước hoặc sau (không phải phía rốn thận): thường là sụn sườn vôi hóa, thuốc cản quang trong ruột. */ protrudes: boolean;
  /** Nằm ngoài vùng thận do mô hình nhận ra (chỉ xét khi đã nhận diện cơ quan). */ outside: boolean; side: Side | null; included: boolean;
}
export interface StoneOptions {
  /** Ngưỡng dò ban đầu (HU). */ seedHU: number; /** Đậm độ vùng lõi tối thiểu (HU). */ minPeak: number;
  /** Bỏ đốm nhỏ hơn mức này (mm³). */ minVolume: number; /** Tỉ lệ đậm độ dùng làm biên từng viên. */ fraction: number;
}
export const STONE_DEFAULTS: StoneOptions = { seedHU: 130, minPeak: 200, minVolume: 5, fraction: 0.5 };
/** Bề dày tối đa của viền mờ quanh viên sỏi do hàm trải điểm (mm). */
const HALO = 1.5;
/** Độ lệch chuẩn bộ lọc Gauss dùng để dò sỏi (mm). Chỉ để dò; thể tích luôn đo trên ảnh gốc. */
const DETECT_SIGMA = 1;

function smooth(src: Int16Array, dims: Vec3, spacing: Vec3): Float32Array {
  const f = Float32Array.from(src), n = Math.max(...dims), t = new Float32Array(n);
  let st = 1;
  for (let ax = 0; ax < 3; ax++) {
    const N = dims[ax], sg = DETECT_SIGMA / spacing[ax], R = Math.min(N - 1, Math.ceil(2.5 * sg)), k = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-((i - R) ** 2) / (2 * sg * sg))), sum = k.reduce((a, b) => a + b, 0);
    for (let q = 0; q < f.length; q++) {
      if (((q / st) | 0) % N) continue; // chỉ xét đầu mỗi hàng theo trục ax
      for (let i = 0; i < N; i++) t[i] = f[q + i * st];
      for (let i = 0; i < N; i++) { let a = 0; for (let j = -R; j <= R; j++) a += k[j + R] * t[Math.max(0, Math.min(N - 1, i + j))]; f[q + i * st] = a / sum; }
    }
    st *= N;
  }
  return f;
}
/** Nhiễu của ảnh đã lọc: trung vị chênh lệch giữa các điểm cách nhau ~5 mm, ít bị ảnh hưởng bởi ranh giới mô. */
function noiseOf(f: Float32Array, dims: Vec3, spacing: Vec3): number {
  const d = Math.round(5 / spacing[0]), out: number[] = [];
  for (let i = 0; i < f.length; i += 7) if (i % dims[0] < dims[0] - d && Math.abs(f[i] - 40) < 150) out.push(Math.abs(f[i + d] - f[i]));
  return out.length ? (1.4826 * out.sort((a, b) => a - b)[out.length >> 1]) / Math.SQRT2 : 0;
}

/**
 * Tách sỏi trong hộp `box`.
 * Mỗi viên có ngưỡng riêng bằng 50 % đậm độ của chính nó (Demehri 2011, doi:10.1148/radiol.10100333).
 * Dò trên ảnh đã lọc nhiễu, đo trên ảnh gốc. Đậm độ của viên là trung bình ảnh gốc ở vùng lõi
 * (nơi ảnh đã lọc đạt ≥ 80 % giá trị đỉnh), nên không bị nhiễu đẩy lên.
 */
export function segmentStones(vol: Volume, box: Box, options: Partial<StoneOptions> = {}): Stone[] {
  const o = { ...STONE_DEFAULTS, ...options }, [nx, ny] = vol.dims, d = vol.data;
  const lo = toIndex(vol, box.min).map((v) => Math.max(0, Math.ceil(v - 1e-6))) as Vec3;
  const hi = toIndex(vol, box.max).map((v, k) => Math.min(vol.dims[k] - 1, Math.floor(v + 1e-6))) as Vec3;
  const m = hi.map((h, k) => h - lo[k] + 1) as Vec3;
  if (m.some((v) => v < 2)) return [];
  const n = m[0] * m[1] * m[2], hu = new Int16Array(n), sy = m[0], sz = m[0] * m[1];
  for (let z = 0, i = 0; z < m[2]; z++) for (let y = 0; y < m[1]; y++) { const p = lo[0] + nx * (lo[1] + y + ny * (lo[2] + z)); hu.set(d.subarray(p, p + m[0]), i); i += m[0]; }
  const sm = smooth(hu, m, vol.spacing), seed = Math.max(o.seedHU, 40 + 6 * noiseOf(sm, m, vol.spacing));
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
    let mx = -Infinity; for (const i of r) if (sm[i] > mx) mx = sm[i];
    let a = 0, k = 0; for (const i of r) if (sm[i] >= 0.8 * mx) { a += hu[i]; k++; }
    return a / k;
  };
  const parts: { vox: number[]; ref: number; thr: number; edge: boolean }[] = [];
  for (let s = 0; s < n; s++) {
    if (comp[s] || sm[s] < seed) continue;
    const id = ++nc, list = [s]; comp[s] = id;
    let edge = false;
    for (let h = 0; h < list.length; h++) {
      const i = list[h], x = i % sy, y = ((i / sy) | 0) % m[1], z = (i / sz) | 0;
      if (!x || !y || !z || x === m[0] - 1 || y === m[1] - 1 || z === m[2] - 1) edge = true;
      each(i, near, (j) => { if (!comp[j] && sm[j] >= seed) { comp[j] = id; list.push(j); } });
    }
    for (const i of [...list]) each(i, halo, (j) => { if (!comp[j] && sm[j] < seed) { comp[j] = id; list.push(j); } }); // chừa chỗ cho biên viên sỏi
    // Điểm khởi đầu: cực đại của ảnh đã lọc, hoặc điểm đậm hẳn còn sót (viên nhạt dính viên đậm không có cực đại riêng).
    const peaks = list.filter((i) => sm[i] >= Math.max(seed, o.minPeak) || (sm[i] >= seed && !each(i, near, (j) => sm[j] > sm[i]))).sort((a, b) => sm[b] - sm[a]);
    for (const p of peaks) {
      if (own[p] || each(p, halo, (j) => own[j] > 0)) continue; // đã gán, hoặc chỉ là viền mờ của viên bên cạnh
      const ref = reference(grow(p, id, sm[p] * o.fraction)), thr = Math.max(ref * o.fraction, 100);
      if (ref < o.minPeak || (hu[p] < thr && sm[p] < thr)) continue;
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
      if (edge) break; // chạm biên: báo một cấu trúc, không tách nhỏ
    }
  }
  const gas: [number, number, number][] = [], G = vol.spacing.map((q) => Math.ceil(5 / q));
  for (let c = -G[2]; c <= G[2]; c++) for (let b = -G[1]; b <= G[1]; b += 2) for (let a = -G[0]; a <= G[0]; a += 2) if (Math.hypot(a * vol.spacing[0], b * vol.spacing[1], c * vol.spacing[2]) <= 5) gas.push([a, b, c]);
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
    const skip = Math.ceil(p.vox.length / 1500), nearGas = p.vox.some((i, q) => q % skip === 0 && each(i, gas, (j) => sm[j] < -500));
    const world = (v: number[]) => toWorld(vol, v.map((q, t) => q + lo[t]) as Vec3);
    const mesh = marchingCubes(f, w, vol.spacing, world(g), 0), dia = maxDiameter(mesh);
    stones.push({
      id: '', volume, meanHU: sum / p.vox.length, refHU: p.ref, threshold: p.thr, centroid: world(c.map((v) => v / p.vox.length)),
      voxels: Uint32Array.from(p.vox, (i) => lo[0] + (i % sy) + nx * (lo[1] + (((i / sy) | 0) % m[1]) + ny * (lo[2] + ((i / sz) | 0)))),
      maxDiameter: dia.length, width: maxWidth(mesh, dia.a, dia.b), ends: [dia.a, dia.b], mesh, touchesEdge: p.edge, nearGas, protrudes: false, outside: false, side: null, included: !p.edge && !nearGas,
    });
  });
  return rename(stones);
}

function rename(stones: Stone[]): Stone[] {
  stones.sort((a, b) => Number(b.included) - Number(a.included) || b.volume - a.volume);
  let ok = 0, no = 0; for (const s of stones) s.id = s.included ? `S${++ok}` : `X${++no}`;
  return stones;
}

/** Hộp bao vùng thận, chừa 8 mm để sỏi sát bao thận không chạm biên. */
export const kidneyBox = (r: { min: Vec3; max: Vec3 }, vol: Volume): Box => ({
  min: r.min.map((v, k) => Math.max(vol.origin[k], v - 8)) as Vec3, max: r.max.map((v, k) => Math.min(vol.origin[k] + (vol.dims[k] - 1) * vol.spacing[k], v + 8)) as Vec3,
});

/**
 * Tìm sỏi ở cả hai thận dựa vào bản đồ cơ quan: chỉ tính cấu trúc có quá nửa thể tích nằm trong vùng thận
 * (nhu mô, xoang, bể thận) và không nằm trong lòng ruột hay trong xương.
 */
export function kidneyStones(vol: Volume, organs: OrganMap, options: Partial<StoneOptions> = {}, sides: Side[] = ['R', 'L']): { stones: Stone[]; boxes: Partial<Record<Side, Box>> } {
  const all: Stone[] = [], boxes: Partial<Record<Side, Box>> = {}, [nx, ny] = vol.dims, bone = new Set<number>([L.ribs, L.rib11_left, L.rib11_right, L.rib12_left, L.rib12_right, L.lumbar, L.spine]), gut = new Set<number>([L.colon, L.small_bowel, L.stomach]);
  const [ox, oy] = organs.dims, around = [0, 1, -1, ox, -ox, ox * oy, -ox * oy];
  for (const side of sides) {
    const r = kidneyRegion(organs, side); if (!r) continue;
    boxes[side] = kidneyBox(r, vol);
    let sx = 0, nk = 0; for (let j = 0; j < r.hull.length; j++) if (r.hull[j]) { sx += j % ox; nk++; } const midX = organs.origin[0] + (sx / nk) * organs.spacing[0], inward = side === 'R' ? 1 : -1;
    for (const s of segmentStones(vol, boxes[side]!, options)) {
      let inK = 0, bad = 0, near = 0, n = 0; const step = Math.max(1, Math.floor(s.voxels.length / 400));
      for (let q = 0; q < s.voxels.length; q += step) {
        const i = s.voxels[q], j = organIndex(organs, toWorld(vol, [i % nx, ((i / nx) | 0) % ny, (i / (nx * ny)) | 0])); n++; if (j < 0) continue;
        if (r.mask[j]) inK++; if (bone.has(organs.labels[j])) bad++; if (around.some((e) => gut.has(organs.labels[j + e]))) near++;
      }
      // Sát lòng ruột (trong 3 mm): thuốc cản quang hoặc phân trong đoạn ruột nằm cạnh thận, không phải sỏi.
      s.side = side; s.outside = inK < 0.5 * n || bad > 0.5 * n; s.nearGas = near > (s.nearGas ? 0 : 0.05 * n);
      // Sỏi trong đài luôn được nhu mô bọc kín; chỉ sỏi bể thận mới nhô ra ngoài, và chỉ về phía rốn thận.
      s.protrudes = inK < 0.95 * n && (s.centroid[0] - midX) * inward < 8;
      s.included = !s.outside && !s.touchesEdge && !s.nearGas && !s.protrudes; all.push(s);
    }
  }
  return { stones: rename(all), boxes };
}

export const summarize = (stones: Stone[]) => {
  const s = stones.filter((x) => x.included);
  return { count: s.length, volume: s.reduce((a, b) => a + b.volume, 0), largest: s.reduce((a, b) => Math.max(a, b.maxDiameter), 0), /** Tổng dài × rộng (mm²), dùng cho mục S của S.T.O.N.E. */ area: s.reduce((a, b) => a + b.maxDiameter * b.width, 0) };
};
