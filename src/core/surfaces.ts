import type { Anatomy } from './anatomy';
import { SKIN_HU } from './anatomy';
import { marchingCubes, type Mesh } from './mesh';
import type { Vec3, Volume } from './types';
import { downsample } from './volume';

export function skinMesh(a: Anatomy): Mesh {
  const [mx, my, mz] = a.grid.dims, d: Vec3 = [mx + 2, my + 2, mz + 2], f = new Float32Array(d[0] * d[1] * d[2]).fill(-1000), sz = mx * my;
  for (let z = 0, i = 0; z < mz; z++) for (let y = 0; y < my; y++) for (let x = 0; x < mx; x++, i++) {
    const h = a.grid.data[i];
    const v = a.body[i] ? Math.max(h, a.air[i] ? 0 : -300) : (x && a.body[i - 1]) || (x < mx - 1 && a.body[i + 1]) || (y && a.body[i - mx]) || (y < my - 1 && a.body[i + mx]) || (z && a.body[i - sz]) || (z < mz - 1 && a.body[i + sz]) ? Math.min(h, -400) : -1000;
    f[x + 1 + d[0] * (y + 1 + d[1] * (z + 1))] = v;
  }
  return marchingCubes(f, d, a.grid.spacing, a.grid.origin.map((o, k) => o - a.grid.spacing[k]) as Vec3, SKIN_HU);
}

export function boneMesh(vol: Volume, a: Anatomy): Mesh {
  const g = downsample(vol, 1.7), [nx, ny, nz] = g.dims, [mx, my, mz] = a.grid.dims, f = new Float32Array(g.data.length).fill(-1000);
  const map = (n: number, k: number, m: number) => Int32Array.from({ length: n }, (_, i) => Math.max(0, Math.min(m - 1, Math.round((g.origin[k] + i * g.spacing[k] - a.grid.origin[k]) / a.grid.spacing[k]))));
  const X = map(nx, 0, mx), Y = map(ny, 1, my), Z = map(nz, 2, mz), reach = a.grid.spacing[0] * 1.5;
  for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) { const r = (Z[z] * my + Y[y]) * mx; for (let x = 0; x < nx; x++, i++) if (a.dBone[r + X[x]] <= reach) f[i] = g.data[i]; }
  return marchingCubes(f, g.dims, g.spacing, g.origin, 170);
}
