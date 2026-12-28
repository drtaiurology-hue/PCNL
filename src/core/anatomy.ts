import { L, maskOn, type OrganMap } from './organs';
import type { Vec3, Volume } from './types';
import { downsample, sample, toIndex, toWorld } from './volume';

/** Ngưỡng biên da: giữa không khí và mô mềm. */
export const SKIN_HU = -350;
const BONE_HU = 200;

export interface Anatomy {
  /** Lưới thô ~2,5 mm dùng cho mặt nạ và khoảng cách. */ grid: Volume;
  body: Uint8Array; bone: Uint8Array;
  /** 1 = phổi, 2 = ruột (khí trong ổ bụng, và ruột do mô hình nhận ra). */ air: Uint8Array;
  dBone: Float32Array; dLung: Float32Array; dGas: Float32Array;
  hasLung: boolean; hasGas: boolean;
  /** Khoảng cách tới gan, lách và tạng khác (túi mật, dạ dày, tụy, mạch máu lớn); null khi chưa nhận diện cơ quan. */ dLiver: Float32Array | null; dSpleen: Float32Array | null; dOther: Float32Array | null;
  /** Tọa độ x của đường mỏm gai tại từng lát lưới, NaN nếu không thấy. */ spineX: Float32Array;
}

function components(mask: Uint8Array, dims: Vec3, visit: (cells: Int32Array) => void) {
  const [nx, ny, nz] = dims, sz = nx * ny, seen = new Uint8Array(mask.length), q = new Int32Array(mask.length);
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    let t = 0; q[t++] = s; seen[s] = 1;
    for (let h = 0; h < t; h++) {
      const i = q[h], x = i % nx, y = ((i / nx) | 0) % ny, z = (i / sz) | 0;
      const go = (j: number) => { if (mask[j] && !seen[j]) { seen[j] = 1; q[t++] = j; } };
      if (x) go(i - 1); if (x < nx - 1) go(i + 1); if (y) go(i - nx); if (y < ny - 1) go(i + nx); if (z) go(i - sz); if (z < nz - 1) go(i + sz);
    }
    visit(q.slice(0, t));
  }
}

function morph(mask: Uint8Array, dims: Vec3, dilate: boolean, within?: Uint8Array): Uint8Array {
  const [nx, ny, nz] = dims, sz = nx * ny, out = new Uint8Array(mask.length);
  for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) {
    if (dilate) out[i] = (!within || within[i]) && (mask[i] || (x && mask[i - 1]) || (x < nx - 1 && mask[i + 1]) || (y && mask[i - nx]) || (y < ny - 1 && mask[i + nx]) || (z && mask[i - sz]) || (z < nz - 1 && mask[i + sz])) ? 1 : 0;
    else out[i] = mask[i] && (!x || mask[i - 1]) && (x === nx - 1 || mask[i + 1]) && (!y || mask[i - nx]) && (y === ny - 1 || mask[i + nx]) ? 1 : 0;
  }
  return out;
}

/** Khoảng cách Euclid (mm) tới ô gần nhất của mặt nạ (Felzenszwalb & Huttenlocher). */
export function distanceTransform(mask: Uint8Array, dims: Vec3, spacing: Vec3): Float32Array {
  const [nx, ny, nz] = dims, INF = 1e12, g = new Float32Array(mask.length), N = Math.max(nx, ny, nz);
  for (let i = 0; i < g.length; i++) g[i] = mask[i] ? 0 : INF;
  const f = new Float64Array(N), v = new Int32Array(N), z = new Float64Array(N + 1);
  const pass = (start: number, st: number, n: number, w: number) => {
    let any = false; for (let i = 0; i < n; i++) { f[i] = g[start + i * st]; if (f[i] < INF) any = true; }
    if (!any) return;
    let k = -1; const w2 = w * w;
    for (let q = 0; q < n; q++) {
      if (f[q] >= INF) continue;
      let s = -Infinity;
      while (k >= 0) { s = (f[q] + w2 * q * q - f[v[k]] - w2 * v[k] * v[k]) / (2 * w2 * (q - v[k])); if (s <= z[k]) k--; else break; }
      if (k < 0) s = -Infinity;
      v[++k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    for (let q = 0, j = 0; q < n; q++) { while (z[j + 1] < q) j++; g[start + q * st] = w2 * (q - v[j]) ** 2 + f[v[j]]; }
  };
  for (let c = 0; c < nz; c++) for (let b = 0; b < ny; b++) pass((c * ny + b) * nx, 1, nx, spacing[0]);
  for (let c = 0; c < nz; c++) for (let a = 0; a < nx; a++) pass(c * ny * nx + a, nx, ny, spacing[1]);
  for (let b = 0; b < ny; b++) for (let a = 0; a < nx; a++) pass(b * nx + a, nx * ny, nz, spacing[2]);
  for (let i = 0; i < g.length; i++) g[i] = g[i] >= INF ? 1e6 : Math.sqrt(g[i]);
  return g;
}

/**
 * Mặt nạ da, xương, khí và bản đồ khoảng cách.
 * `ignore`: chỉ số điểm ảnh sỏi, không tính là xương. `target`: cấu trúc đậm độ cao chứa đài đích
 * (thuốc cản quang trong đài bể thận) cũng không tính là xương.
 */
export function buildAnatomy(vol: Volume, ignore: Uint32Array[] = [], target?: Vec3, organs?: OrganMap | null): Anatomy {
  const grid = downsample(vol, 2.5), dims = grid.dims, [mx, my, mz] = dims, n = mx * my * mz, cell = grid.spacing[0] * grid.spacing[1] * grid.spacing[2];
  const f = grid.spacing.map((s, k) => Math.round(s / vol.spacing[k])) as Vec3, [nx, ny] = vol.dims;
  // Thân người: ngưỡng, tách khỏi bàn chụp, lấy khối lớn nhất, lấp đầy khoang khí theo từng lát.
  const solid = new Uint8Array(n); for (let i = 0; i < n; i++) solid[i] = grid.data[i] > SKIN_HU ? 1 : 0;
  let best: Int32Array = new Int32Array(0); components(morph(solid, dims, false), dims, (c) => { if (c.length > best.length) best = c; });
  let body: Uint8Array = new Uint8Array(n); for (const i of best) body[i] = 1;
  body = morph(morph(body, dims, true, solid), dims, true, solid);
  // Ngoài thân: loang từ rìa ảnh qua mọi ô không thuộc thân (tính cả đệm bàn chụp); phần còn kín là khoang trong thân.
  const q = new Int32Array(mx * my), flood = (o: number, pass: (i: number) => boolean) => {
    const out = new Uint8Array(mx * my); let t = 0;
    const go = (i: number) => { if (!out[i] && pass(o + i)) { out[i] = 1; q[t++] = i; } };
    const seed = (i: number) => { if (grid.data[o + i] < -960) go(i); };
    for (let x = 0; x < mx; x++) { seed(x); seed((my - 1) * mx + x); }
    for (let y = 0; y < my; y++) { seed(y * mx); seed(y * mx + mx - 1); }
    for (let h = 0; h < t; h++) { const i = q[h], x = i % mx; if (x) go(i - 1); if (x < mx - 1) go(i + 1); if (i >= mx) go(i - mx); if (i < mx * (my - 1)) go(i + mx); }
    return out;
  };
  // Phổi chạm rìa trường chụp (thân tràn khỏi khung) bị loang nhầm ra ngoài: nhận lại khối đậm độ phổi được mô bao quanh ≥ 65 %.
  const maybe = new Uint8Array(n), open = new Uint8Array(n);
  for (let z = 0; z < mz; z++) { const o = z * mx * my, out = flood(o, (i) => !body[i] && grid.data[i] < -960); for (let i = 0; i < mx * my; i++) { open[o + i] = out[i]; maybe[o + i] = !out[i] && !body[o + i] ? 1 : 0; } }
  const lungs: Int32Array[] = [];
  components(maybe, dims, (c) => {
    if (c.length * cell < 5000) return;
    let b = 0, o = 0; for (const i of c) for (const d of [-1, 1, -mx, mx]) { if (body[i + d]) b++; else if (open[i + d]) o++; }
    if (b > 0.65 * (b + o)) lungs.push(c);
  });
  for (const c of lungs) for (const i of c) body[i] = 1;
  for (let z = 0; z < mz; z++) { const o = z * mx * my, out = flood(o, (i) => !body[i]); for (let i = 0; i < mx * my; i++) if (!out[i]) body[o + i] = 1; }
  // Xương: ô có ≥ 20 % điểm ảnh > 200 HU.
  const cnt = new Uint16Array(n), need = Math.max(1, Math.ceil(0.2 * f[0] * f[1] * f[2]));
  for (let z = 0; z < mz * f[2]; z++) for (let y = 0; y < my * f[1]; y++) {
    const p = (z * ny + y) * nx, r = (((z / f[2]) | 0) * my + ((y / f[1]) | 0)) * mx;
    for (let x = 0, o = 0; o < mx; o++) for (let k = 0; k < f[0]; k++, x++) if (vol.data[p + x] > BONE_HU) cnt[r + o]++;
  }
  const cellOf = (i: number) => { const x = ((i % nx) / f[0]) | 0, y = ((((i / nx) | 0) % ny) / f[1]) | 0, z = (((i / (nx * ny)) | 0) / f[2]) | 0; return x < mx && y < my && z < mz ? (z * my + y) * mx + x : -1; };
  const dense = new Uint8Array(n); for (let i = 0; i < n; i++) dense[i] = body[i] && cnt[i] >= need ? 1 : 0;
  let skip: Uint8Array = new Uint8Array(n); for (const s of ignore) for (const i of s) { const c = cellOf(i); if (c >= 0) skip[c] = 1; }
  skip = morph(skip, dims, true); for (let i = 0; i < n; i++) if (skip[i]) dense[i] = 0;
  const bowel = organs ? maskOn(organs, grid, [L.colon, L.small_bowel]) : null, lungs2 = organs ? maskOn(organs, grid, [L.lung_right, L.lung_left]) : null;
  if (organs) { const gut = maskOn(organs, grid, [L.colon, L.small_bowel, L.stomach]); for (let i = 0; i < n; i++) if (gut[i]) dense[i] = 0; } // thuốc cản quang trong lòng ruột không phải xương
  const ti = target && toIndex(grid, target).map(Math.round), bone = new Uint8Array(n);
  components(dense, dims, (c) => {
    if (c.length * cell < 300) return;
    if (ti && c.some((i) => Math.hypot((i % mx) - ti[0], (((i / mx) | 0) % my) - ti[1], ((i / (mx * my)) | 0) - ti[2]) <= 3)) return;
    for (const i of c) bone[i] = 1;
  });
  // Khí trong thân: phổi (lớn hoặc chạm lát trên cùng) và khí ruột.
  const gas = new Uint8Array(n), air = new Uint8Array(n); for (let i = 0; i < n; i++) gas[i] = body[i] && grid.data[i] < -400 ? 1 : 0;
  let hasLung = false, hasGas = false;
  components(gas, dims, (c) => {
    if (c.length * cell < 100) return;
    // Nhu mô phổi khoảng −850 HU, khí ruột gần −1000 HU. Khối khí chạm lát trên cùng cũng coi là phổi cho an toàn.
    const mid = Int16Array.from(c, (i) => grid.data[i]).sort()[c.length >> 1];
    const lung = c.length * cell > 1000 && ((mid > -940 && c.length * cell > 50000) || c.some((i) => ((i / (mx * my)) | 0) >= mz - 2));
    if (lung) hasLung = true; else hasGas = true;
    for (const i of c) air[i] = lung ? 1 : 2;
  });
  if (bowel && lungs2) for (let i = 0; i < n; i++) {
    if (lungs2[i]) { air[i] = 1; hasLung = true; } // mô hình và ngưỡng khí bổ sung cho nhau: lấy hợp của hai cách
    else if (bowel[i]) { air[i] = 2; hasGas = true; }
  }
  const only = (k: number) => air.map((v) => (v === k ? 1 : 0)) as Uint8Array;
  // Đường mỏm gai: điểm xương sau nhất gần trục giữa thân.
  const raw = new Float32Array(mz).fill(NaN);
  for (let z = 0; z < mz; z++) {
    let sx = 0, k = 0; for (let i = 0; i < mx * my; i++) if (body[z * mx * my + i]) { sx += i % mx; k++; }
    if (!k) continue;
    const cx = sx / k, w = 30 / grid.spacing[0], back: [number, number][] = [];
    for (let y = my - 1, found = -1; y >= 0 && (found < 0 || found - y <= 1); y--) for (let x = Math.max(0, Math.ceil(cx - w)); x <= Math.min(mx - 1, cx + w); x++)
      if (bone[(z * my + y) * mx + x]) { if (found < 0) found = y; back.push([x, y]); }
    if (back.length) raw[z] = grid.origin[0] + (back.reduce((a, b) => a + b[0], 0) / back.length) * grid.spacing[0];
  }
  const win = Math.round(40 / grid.spacing[2]), spineX = raw.map((_, z) => {
    const a = [...raw.slice(Math.max(0, z - win), z + win + 1)].filter((v) => !Number.isNaN(v)).sort((x, y) => x - y);
    return a.length ? a[a.length >> 1] : NaN;
  });
  const far = (set: number[]) => (organs ? distanceTransform(maskOn(organs, grid, set), dims, grid.spacing) : null);
  return { grid, body, bone, air, hasLung, hasGas, spineX, dLiver: far([L.liver]), dSpleen: far([L.spleen]), dOther: far([L.gallbladder, L.stomach, L.pancreas, L.vessels]), dBone: distanceTransform(bone, dims, grid.spacing), dLung: distanceTransform(only(1), dims, grid.spacing), dGas: distanceTransform(only(2), dims, grid.spacing) };
}

const cellAt = (a: Anatomy, p: Vec3): number => {
  const i = toIndex(a.grid, p).map(Math.round), d = a.grid.dims;
  return i.some((v, k) => v < 0 || v >= d[k]) ? -1 : (i[2] * d[1] + i[1]) * d[0] + i[0];
};
/** Khoảng cách từ điểm tới bề mặt cấu trúc, trừ nửa ô lưới để thiên về an toàn. */
export const distanceAt = (a: Anatomy, map: Float32Array, p: Vec3) => { const c = cellAt(a, p); return c < 0 ? 1e6 : Math.max(0, map[c] - a.grid.spacing[0] / 2); };

/** Đi từ `from` theo hướng `dir` đến khi ra khỏi da. Trả về null nếu tia rời trường chụp khi còn trong cơ thể. */
export function traceToSkin(vol: Volume, a: Anatomy, from: Vec3, dir: Vec3): { point: Vec3; depth: number } | null {
  const at = (t: number): Vec3 => [from[0] + dir[0] * t, from[1] + dir[1] * t, from[2] + dir[2] * t];
  let last = -1;
  for (let t = 0; t < 600; t += 1) {
    const c = cellAt(a, at(t));
    if (c < 0) return null; // hết ảnh mà chưa thấy không khí bên ngoài
    if (a.body[c]) last = t; else if (last < 0 || t - last > 8) break;
  }
  if (last < 0) return null;
  // Tinh chỉnh trên ảnh gốc: chỗ HU cắt ngưỡng da, gần biên mặt nạ nhất tính từ ngoài vào.
  const hu = (t: number) => { const p = at(t); return sample(vol, p[0], p[1], p[2]); };
  for (let t = last + 5; t > last - 6; t -= 0.25) if (hu(t) > SKIN_HU && hu(t + 0.25) <= SKIN_HU) {
    const h0 = hu(t), h1 = hu(t + 0.25), d = t + (0.25 * (h0 - SKIN_HU)) / (h0 - h1);
    return { point: at(d), depth: d };
  }
  return { point: at(last), depth: last };
}

export const spineAt = (a: Anatomy, z: number) => a.spineX[Math.max(0, Math.min(a.grid.dims[2] - 1, Math.round((z - a.grid.origin[2]) / a.grid.spacing[2])))];
export const gridWorld = (a: Anatomy, i: Vec3) => toWorld(a.grid, i);
