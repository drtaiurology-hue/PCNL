import type { Vec3, Volume } from './types';

export const toIndex = (v: Volume, p: Vec3): Vec3 =>
  [(p[0] - v.origin[0]) / v.spacing[0], (p[1] - v.origin[1]) / v.spacing[1], (p[2] - v.origin[2]) / v.spacing[2]];
export const toWorld = (v: Volume, i: Vec3): Vec3 =>
  [v.origin[0] + i[0] * v.spacing[0], v.origin[1] + i[1] * v.spacing[1], v.origin[2] + i[2] * v.spacing[2]];
export const volumeMax = (v: Volume): Vec3 => toWorld(v, [v.dims[0] - 1, v.dims[1] - 1, v.dims[2] - 1]);

export function inside(v: Volume, p: Vec3): boolean {
  const i = toIndex(v, p);
  return i.every((x, k) => x >= -0.001 && x <= v.dims[k] - 0.999);
}

/** Nội suy ba chiều; ngoài khối trả về `outside`. */
export function sample(v: Volume, x: number, y: number, z: number, outside = -1024): number {
  const [nx, ny, nz] = v.dims;
  const fx = (x - v.origin[0]) / v.spacing[0], fy = (y - v.origin[1]) / v.spacing[1], fz = (z - v.origin[2]) / v.spacing[2];
  if (!(fx >= 0 && fy >= 0 && fz >= 0 && fx <= nx - 1 && fy <= ny - 1 && fz <= nz - 1)) return outside;
  const x0 = Math.min(fx | 0, nx - 2), y0 = Math.min(fy | 0, ny - 2), z0 = Math.min(fz | 0, nz - 2);
  const a = fx - x0, b = fy - y0, c = fz - z0, d = v.data;
  const i = x0 + nx * (y0 + ny * z0), sy = nx, sz = nx * ny;
  const c00 = d[i] * (1 - a) + d[i + 1] * a, c10 = d[i + sy] * (1 - a) + d[i + sy + 1] * a;
  const c01 = d[i + sz] * (1 - a) + d[i + sz + 1] * a, c11 = d[i + sy + sz] * (1 - a) + d[i + sy + sz + 1] * a;
  return (c00 * (1 - b) + c10 * b) * (1 - c) + (c01 * (1 - b) + c11 * b) * c;
}

/** Thu nhỏ khối bằng trung bình ô, bước xấp xỉ `step` mm mỗi trục. */
export function downsample(v: Volume, step: number): Volume {
  const f = v.spacing.map((s) => Math.max(1, Math.round(step / s))) as Vec3;
  const dims = v.dims.map((n, k) => Math.max(1, Math.floor(n / f[k]))) as Vec3;
  const [nx, ny] = v.dims, [mx, my, mz] = dims;
  const out = new Int16Array(mx * my * mz), acc = new Float32Array(mx * my);
  for (let z = 0; z < mz; z++) {
    acc.fill(0);
    for (let dz = 0; dz < f[2]; dz++) {
      const zo = (z * f[2] + dz) * nx * ny;
      for (let y = 0; y < my * f[1]; y++) {
        const yo = zo + y * nx, ro = ((y / f[1]) | 0) * mx;
        for (let x = 0, o = 0; o < mx; o++) for (let k = 0; k < f[0]; k++, x++) acc[ro + o] += v.data[yo + x];
      }
    }
    const n = f[0] * f[1] * f[2];
    for (let i = 0; i < acc.length; i++) out[z * mx * my + i] = acc[i] / n;
  }
  const spacing = v.spacing.map((s, k) => s * f[k]) as Vec3;
  const origin = v.origin.map((o, k) => o + (v.spacing[k] * (f[k] - 1)) / 2) as Vec3;
  return { ...v, data: out, dims, spacing, origin };
}
