import type { Volume } from './types';

/**
 * Đối chiếu tư thế ghi trong phim với giải phẫu: cột sống phải ở phía sau, phổi phải ở phía đầu.
 * Kỹ thuật viên khai sai tư thế thì toàn bộ hệ tọa độ bị xoay 180° và BÊN PHẢI, BÊN TRÁI BỊ ĐẢO.
 * Trả +1 nếu khớp, −1 nếu ngược, 0 nếu không đủ dữ kiện.
 */
export function checkOrientation(vol: Volume): { spine: number; lung: number } {
  const [nx, ny, nz] = vol.dims, d = vol.data, st = vol.spacing.map((s) => Math.max(1, Math.round(4 / s))), sz = nx * ny, cell = vol.spacing.reduce((a, s, k) => a * s * st[k], 1) / 1000;
  const dy: number[] = [], lung: number[] = [];
  for (let z = 0; z < nz; z += st[2]) {
    let n = 0, sx = 0, sy = 0, lg = 0;
    for (let y = st[1]; y < ny - st[1]; y += st[1]) for (let x = st[0]; x < nx - st[0]; x += st[0]) {
      const i = z * sz + y * nx + x, h = d[i];
      if (h > -200) { n++; sx += x; sy += y; }
      // Nhu mô phổi −950 đến −600 HU ở cả điểm lân cận; khí ruột gần −1000 HU nên không lẫn.
      else if (h > -950 && h < -600 && [st[0], -st[0], st[1] * nx, -st[1] * nx].every((o) => d[i + o] > -960 && d[i + o] < -560)) lg++;
    }
    lung.push(lg * cell); if (n * cell < 20 * vol.spacing[2] * st[2] / 4) continue;
    const cx = sx / n, cy = sy / n, w = 40 / vol.spacing[0]; let b = 0, by = 0;
    for (let y = 0; y < ny; y += st[1]) for (let x = Math.max(0, Math.round(cx - w)); x < Math.min(nx, cx + w); x += st[0]) if (d[z * sz + y * nx + x] > 220) { b++; by += y; }
    if (b > 8) dy.push((by / b - cy) * vol.spacing[1]);
  }
  const half = lung.length >> 1, low = lung.slice(0, half).reduce((a, b) => a + b, 0), high = lung.slice(-half).reduce((a, b) => a + b, 0), mid = dy.sort((a, b) => a - b)[dy.length >> 1] ?? 0;
  return { spine: dy.length * vol.spacing[2] * st[2] < 40 || Math.abs(mid) < 12 ? 0 : Math.sign(mid), lung: Math.max(low, high) < 150 || Math.max(low, high) < 4 * Math.min(low, high) ? 0 : high > low ? 1 : -1 };
}

/** Xoay khối ảnh 180° (không soi gương) cho đúng giải phẫu khi tư thế ghi sai. Sửa trực tiếp trên `vol`. */
export function fixOrientation(vol: Volume): Volume {
  const c = checkOrientation(vol), fy = c.spine < 0, fz = c.lung < 0;
  if (!fy && !fz) return vol;
  const [nx, ny, nz] = vol.dims, d = vol.data, sz = nx * ny, fx = fy !== fz; // hai trục đổi chiều thì là phép xoay
  if (fz) { const t = new Int16Array(sz); for (let a = 0, b = nz - 1; a < b; a++, b--) { t.set(d.subarray(a * sz, (a + 1) * sz)); d.copyWithin(a * sz, b * sz, (b + 1) * sz); d.set(t, b * sz); } }
  if (fy) { const t = new Int16Array(nx); for (let z = 0; z < nz; z++) for (let a = 0, b = ny - 1; a < b; a++, b--) { const p = z * sz + a * nx, q = z * sz + b * nx; t.set(d.subarray(p, p + nx)); d.copyWithin(p, q, q + nx); d.set(t, q); } }
  if (fx) for (let i = 0; i < d.length; i += nx) d.subarray(i, i + nx).reverse();
  const old = vol.meta.patientPosition, now = old.replace(/^(HF|FF)/, (m) => (fz ? (m === 'HF' ? 'FF' : 'HF') : m)).replace(/[SP]$/, (m) => (fy ? (m === 'S' ? 'P' : 'S') : m));
  vol.meta = { ...vol.meta, patientPosition: now };
  vol.warnings.unshift(`Tư thế ghi trong phim (${old || 'trống'}) trái với giải phẫu: ${[fy && 'cột sống nằm ở phía trước', fz && 'phổi nằm ở phía chân'].filter(Boolean).join(', ')}. Phần mềm đã xoay ảnh lại cho đúng${fx ? ', nên bên phải và bên trái đổi chỗ so với phim gốc' : ''}. Phải đối chiếu bên có sỏi với hồ sơ trước khi dùng.`);
  return vol;
}
