import { edgeTable, triTable } from 'three/examples/jsm/objects/MarchingCubes.js';
import type { Vec3 } from './types';

export interface Mesh { positions: Float32Array; indices: Uint32Array }

/** Marching cubes trên trường `f` (đẳng trị `iso`, bên trong ≥ iso), tọa độ ra theo mm. */
export function marchingCubes(f: ArrayLike<number>, dims: Vec3, spacing: Vec3, origin: Vec3, iso: number): Mesh {
  const [nx, ny, nz] = dims, sy = nx, sz = nx * ny, pos: number[] = [], idx: number[] = [];
  // Mỗi cạnh lưới dùng chung một đỉnh; giữ hai lớp z gần nhất.
  let lo = new Int32Array(sz * 3).fill(-1), hi = new Int32Array(sz * 3).fill(-1);
  const E: [number, number, number, number][] = [[0, 0, 0, 0], [1, 0, 0, 1], [0, 1, 0, 0], [0, 0, 0, 1], [0, 0, 1, 0], [1, 0, 1, 1], [0, 1, 1, 0], [0, 0, 1, 1], [0, 0, 0, 2], [1, 0, 0, 2], [1, 1, 0, 2], [0, 1, 0, 2]];
  const step = [1, sy, sz], v = new Int32Array(12);
  for (let z = 0; z < nz - 1; z++) {
    for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
      const q = x + y * sy + z * sz;
      let c = 0;
      if (f[q] < iso) c |= 1; if (f[q + 1] < iso) c |= 2; if (f[q + sy + 1] < iso) c |= 4; if (f[q + sy] < iso) c |= 8;
      if (f[q + sz] < iso) c |= 16; if (f[q + sz + 1] < iso) c |= 32; if (f[q + sz + sy + 1] < iso) c |= 64; if (f[q + sz + sy] < iso) c |= 128;
      const bits = edgeTable[c];
      if (!bits) continue;
      for (let e = 0; e < 12; e++) if (bits & (1 << e)) {
        const [dx, dy, dz, a] = E[e], cache = dz ? hi : lo, key = ((y + dy) * nx + x + dx) * 3 + a;
        if (cache[key] < 0) {
          const p = q + dx + dy * sy + dz * sz, f0 = f[p], f1 = f[p + step[a]], t = Math.abs(f1 - f0) < 1e-9 ? 0.5 : (iso - f0) / (f1 - f0);
          cache[key] = pos.length / 3;
          pos.push(origin[0] + (x + dx + (a === 0 ? t : 0)) * spacing[0], origin[1] + (y + dy + (a === 1 ? t : 0)) * spacing[1], origin[2] + (z + dz + (a === 2 ? t : 0)) * spacing[2]);
        }
        v[e] = cache[key];
      }
      for (let i = c * 16; triTable[i] !== -1; i += 3) idx.push(v[triTable[i]], v[triTable[i + 1]], v[triTable[i + 2]]); // pháp tuyến hướng ra ngoài
    }
    [lo, hi] = [hi, lo]; hi.fill(-1);
  }
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}

export function meshVolume(m: Mesh): number {
  const p = m.positions; let v = 0;
  for (let i = 0; i < m.indices.length; i += 3) {
    const a = m.indices[i] * 3, b = m.indices[i + 1] * 3, c = m.indices[i + 2] * 3;
    v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return Math.abs(v) / 6;
}

/** Đường kính lớn nhất (Feret 3D) và hai đầu mút. */
export function maxDiameter(m: Mesh): { length: number; a: Vec3; b: Vec3 } {
  const p = m.positions, n = p.length / 3, N = 300, pick = new Set<number>();
  for (let k = 0; k < N; k++) {
    const h = 1 - (k + 0.5) / N, r = Math.sqrt(1 - h * h), t = k * 2.399963, d = [r * Math.cos(t), r * Math.sin(t), h];
    let mx = -Infinity, mn = Infinity, im = 0, jm = 0;
    for (let i = 0; i < n; i++) { const s = p[3 * i] * d[0] + p[3 * i + 1] * d[1] + p[3 * i + 2] * d[2]; if (s > mx) { mx = s; im = i; } if (s < mn) { mn = s; jm = i; } }
    pick.add(im); pick.add(jm);
  }
  const q = [...pick], at = (i: number): Vec3 => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
  let best = { length: 0, a: [0, 0, 0] as Vec3, b: [0, 0, 0] as Vec3 };
  for (let i = 0; i < q.length; i++) for (let j = i + 1; j < q.length; j++) {
    const a = at(q[i]), b = at(q[j]), l = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    if (l > best.length) best = { length: l, a, b };
  }
  return best;
}

/** Bề rộng lớn nhất theo phương vuông góc với trục dài a–b (mm). */
export function maxWidth(m: Mesh, a: Vec3, b: Vec3): number {
  const p = m.positions, d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(d[0], d[1], d[2]) || 1, k = Math.abs(d[0]) < 0.6 * l ? [1, 0, 0] : [0, 1, 0];
  let u = [d[1] * k[2] - d[2] * k[1], d[2] * k[0] - d[0] * k[2], d[0] * k[1] - d[1] * k[0]]; const n = Math.hypot(u[0], u[1], u[2]) || 1; u = u.map((v) => v / n);
  const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]].map((v) => v / l); let best = 0;
  for (let t = 0; t < 36; t++) {
    const c = Math.cos((t * Math.PI) / 36), s = Math.sin((t * Math.PI) / 36), e = [0, 1, 2].map((i) => c * u[i] + s * w[i]); let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < p.length; i += 3) { const q = p[i] * e[0] + p[i + 1] * e[1] + p[i + 2] * e[2]; if (q < lo) lo = q; if (q > hi) hi = q; }
    best = Math.max(best, hi - lo);
  }
  return best;
}
