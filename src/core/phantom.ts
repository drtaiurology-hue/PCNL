import { L, type OrganMap } from './organs';
import type { StudyMeta, Vec3, Volume } from './types';

export interface Ball { c: Vec3; r: Vec3; hu: number }
export interface PhantomOptions { stones?: Ball[]; spacing?: Vec3; noise?: number; blur?: boolean; seed?: number; bare?: boolean; dims?: Vec3; origin?: Vec3 }

export const DEMO_STONES: Ball[] = [
  { c: [-52, 24, 0], r: [8, 7, 11], hu: 1150 },
  { c: [-68, 34, -26], r: [4.5, 4.5, 5], hu: 900 },
  { c: [-70, 30, -13], r: [3, 3, 3.5], hu: 700 },
  { c: [-64, 32, 27], r: [2.5, 2.5, 2.5], hu: 480 },
];
/** Đài dưới sau và cổ đài của ca mẫu (thận phải). */
export const DEMO_TARGET: Vec3 = [-69, 38, -30];
export const DEMO_AXIS: Vec3 = [-56, 25, -10];
export const DEMO_RIB12: Vec3 = [-115, 46, 24];
export const DEMO_CREST: Vec3 = [-95, 55, -99];

const META: StudyMeta = {
  patientName: 'Ca mẫu mô phỏng', patientId: 'PHANTOM', birthDate: '', sex: '', studyDate: '', seriesDescription: 'Mô hình số bụng, nằm ngửa',
  seriesUid: '1.2.826.0.1.3680043.10.1234.1', patientPosition: 'HFS', sliceThickness: 1, kvp: '120', kernel: '', contrast: '', synthetic: true,
};

function rng(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Mô hình số thân người nằm ngửa. `bare` chỉ gồm nền mô mềm và sỏi, dùng để đo sai số. */
export function makePhantom(o: PhantomOptions = {}): Volume {
  const spacing = o.spacing ?? [1, 1, 1];
  const origin = o.origin ?? (o.bare ? [-30, -30, -30] : [-190, -125, -140]);
  const ext = o.bare ? [60, 60, 60] : [380, 250, 300];
  const dims = o.dims ?? (ext.map((e, k) => Math.round(e / spacing[k])) as Vec3);
  const [nx, ny, nz] = dims, f = new Float32Array(nx * ny * nz).fill(o.bare ? 30 : -1000);
  // Tô vật thể; `fn` trả về khoảng cách có dấu (âm = bên trong), biên được làm mờ theo thể tích riêng phần.
  const paint = (lo: Vec3, hi: Vec3, hu: number, fn: (x: number, y: number, z: number) => number) => {
    const a = lo.map((v, k) => Math.max(0, Math.floor((v - origin[k]) / spacing[k]) - 1)), b = hi.map((v, k) => Math.min(dims[k] - 1, Math.ceil((v - origin[k]) / spacing[k]) + 1));
    const w = Math.max(...spacing);
    for (let k = a[2]; k <= b[2]; k++) for (let j = a[1]; j <= b[1]; j++) for (let i = a[0]; i <= b[0]; i++) {
      const d = fn(origin[0] + i * spacing[0], origin[1] + j * spacing[1], origin[2] + k * spacing[2]);
      if (d >= w / 2) continue;
      const p = k * nx * ny + j * nx + i, t = d <= -w / 2 ? 1 : 0.5 - d / w;
      f[p] += (hu - f[p]) * t;
    }
  };
  const ell = (c: Vec3, r: Vec3, hu: number, clip?: (x: number, y: number, z: number) => number) =>
    paint([c[0] - r[0], c[1] - r[1], c[2] - r[2]], [c[0] + r[0], c[1] + r[1], c[2] + r[2]], hu, (x, y, z) => {
      const u = (x - c[0]) / r[0], v = (y - c[1]) / r[1], w = (z - c[2]) / r[2], q = Math.hypot(u, v, w);
      const g = Math.hypot(u / r[0], v / r[1], w / r[2]) || 1e-9, d = q < 1e-6 ? -Math.min(...r) : (q * (q - 1)) / g;
      return clip ? Math.max(d, clip(x, y, z)) : d;
    });
  const capsule = (p: Vec3, q: Vec3, r: number, hu: number) =>
    paint([0, 1, 2].map((k) => Math.min(p[k], q[k]) - r) as Vec3, [0, 1, 2].map((k) => Math.max(p[k], q[k]) + r) as Vec3, hu, (x, y, z) => {
      const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], e = [x - p[0], y - p[1], z - p[2]];
      const t = Math.max(0, Math.min(1, (d[0] * e[0] + d[1] * e[1] + d[2] * e[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2)));
      return Math.hypot(e[0] - t * d[0], e[1] - t * d[1], e[2] - t * d[2]) - r;
    });

  if (!o.bare) {
    const lo: Vec3 = [-190, -125, -145], hi: Vec3 = [190, 125, 165];
    const oval = (a: number, b: number, back: number) => (x: number, y: number) => {
      const q = Math.hypot(x / a, y / b), g = Math.hypot(x / (a * a), y / (b * b)) || 1e-9;
      return Math.max((q * (q - 1)) / g, y - back); // lưng bị bàn ép phẳng
    };
    paint([-200, 104, -145], [200, 109, 165], -150, (x, y) => Math.max(Math.abs(y - 106) - 2, Math.abs(x) - 188)); // bàn chụp
    paint(lo, hi, -95, oval(168, 104, 94)); // da và mỡ dưới da
    paint(lo, hi, 50, oval(148, 86, 78)); // cơ thành bụng
    paint(lo, hi, -85, (x, y) => Math.max(oval(128, 70, 52)(x, y))); // mỡ trong ổ bụng, sau phúc mạc
    ell([-75, -20, 85], [65, 52, 62], 58); ell([95, 5, 85], [32, 40, 45], 50); // gan, lách
    for (const s of [-1, 1]) {
      ell([s * 78, 10, 165], [48, 56, 78], -850); // phổi
      capsule([s * 118, -22, -140], [s * 112, -18, 40], 17, 30); capsule([s * 118, -28, -140], [s * 112, -24, 40], 10, -990); // đại tràng có hơi
      capsule([s * 32, 45, -140], [s * 26, 38, 60], 17, 52); // cơ thắt lưng
      // Xương sườn 10–12, chạy ra ngoài và xuống dưới
      for (const [z0, end] of [[112, 2.1], [84, 1.75], [52, 1.02]] as const) {
        let p: Vec3 | null = null;
        for (let t = 0.22; t <= end; t += 0.06) {
          const q: Vec3 = [s * 137 * Math.sin(t), 78 * Math.cos(t) + 4, z0 - 28 * t];
          if (p) capsule(p, q, 4.6, 520);
          p = q;
        }
      }
      // Cánh chậu
      for (let t = 0.35; t < 1.5; t += 0.07) {
        const top = -98 - 26 * (t - 0.75) ** 2 * 2.5, x = s * 122 * Math.sin(t), y = 62 * Math.cos(t) + 10;
        capsule([x, y, -145], [x, y, top], 5, 480);
      }
      // Thận và hệ thống đài bể thận ứ nước nhẹ
      ell([s * 62, 25, 0], [27, 25, 56], 34);
      ell([s * 47, 22, 0], [13, 10, 17], 6);
      for (const [dx, dy, dz] of [[-7, 13, -30], [-9, 5, -14], [-9, 6, 12], [-3, 8, 29]]) {
        const c: Vec3 = [s * (62 - dx), 25 + dy, dz];
        capsule([s * 50, 23, dz * 0.35], c, 3.2, 6); ell(c, [7, 7, 7], 6);
      }
    }
    for (let z = -150; z < 170; z += 34) { // cột sống: thân đốt, cung sau, mỏm gai
      paint([-24, 5, z], [24, 45, z + 28], 230, (x, y, w) => Math.max(Math.hypot(x / 23, (y - 24) / 18) * 18 - 18, z - w, w - z - 28));
      for (const s of [-1, 1]) capsule([s * 14, 40, z + 18], [s * 9, 58, z + 14], 4.5, 420);
      paint([-4, 56, z], [4, 82, z + 20], 420, (x, y, w) => Math.max(Math.abs(x) - 3, Math.abs(y - 69) - 12, Math.abs(w - z - 9) - 9));
    }
  }
  for (const s of o.stones ?? (o.bare ? [] : DEMO_STONES)) ell(s.c, s.r, s.hu);

  if (o.blur !== false) { // hàm trải điểm ~1,3 mm FWHM
    const tmp = new Float32Array(Math.max(nx, ny, nz));
    [[nx, 1, 0], [ny, nx, 1], [nz, nx * ny, 2]].forEach(([n, st, ax]) => {
      const sg = 0.55 / spacing[ax], R = Math.min(4, Math.ceil(3 * sg)), k = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-((i - R) ** 2) / (2 * sg * sg)));
      const sum = k.reduce((a, b) => a + b, 0); if (R < 1) return;
      const lines = f.length / n;
      for (let l = 0; l < lines; l++) {
        const base = ax === 0 ? l * nx : ax === 1 ? ((l / nx) | 0) * nx * ny + (l % nx) : l;
        for (let i = 0; i < n; i++) tmp[i] = f[base + i * st];
        for (let i = 0; i < n; i++) { let a = 0; for (let j = -R; j <= R; j++) a += k[j + R] * tmp[Math.min(n - 1, Math.max(0, i + j))]; f[base + i * st] = a / sum; }
      }
    });
  }
  const rand = rng(o.seed ?? 7), sd = o.noise ?? 12, tab = new Float32Array(65537);
  for (let i = 0; i < tab.length; i++) tab[i] = sd * Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(6.283185 * rand());
  const data = new Int16Array(f.length);
  for (let i = 0, k = 0; i < f.length; i++) { if (i % 257 === 0) k = (rand() * 65537) | 0; data[i] = Math.max(-1024, Math.round(f[i] + tab[k])); if (++k >= 65537) k = 0; }
  return { data, dims, spacing: [...spacing], origin: [...origin], meta: { ...META, sliceThickness: spacing[2] }, warnings: [] };
}

/** Nhãn cơ quan theo đúng hình học của mô hình số. */
function phantomLabel(x: number, y: number, z: number): number {
  const e = (c: Vec3, r: Vec3) => ((x - c[0]) / r[0]) ** 2 + ((y - c[1]) / r[1]) ** 2 + ((z - c[2]) / r[2]) ** 2 < 1;
  for (const s of [-1, 1]) {
    if (e([s * 62, 25, 0], [27, 25, 56])) return e([s * 47, 22, 0], [13, 10, 17]) ? 0 : s < 0 ? L.kidney_right : L.kidney_left;
    if (Math.hypot(x - s * (118 - 0.033 * (z + 140)), y + 23) < 17 && z < 40) return L.colon;
    if (e([s * 78, 10, 165], [48, 56, 78])) return s < 0 ? L.lung_right : L.lung_left;
    for (let t = 0.22; t <= 1.02; t += 0.06) if (Math.hypot(x - s * 137 * Math.sin(t), y - 78 * Math.cos(t) - 4, z - 52 + 28 * t) < 5) return s < 0 ? L.rib12_right : L.rib12_left;
    for (let t = 0.22; t <= 1.75; t += 0.06) if (Math.hypot(x - s * 137 * Math.sin(t), y - 78 * Math.cos(t) - 4, z - 84 + 28 * t) < 5) return s < 0 ? L.rib11_right : L.rib11_left;
    for (let t = 0.35; t < 1.5; t += 0.07) if (Math.hypot(x - s * 122 * Math.sin(t), y - 62 * Math.cos(t) - 10) < 5 && z < -98 - 65 * (t - 0.75) ** 2) return s < 0 ? L.hip_right : L.hip_left;
  }
  if (e([-75, -20, 85], [65, 52, 62])) return L.liver;
  if (Math.abs(x) < 23 && y > 5 && y < 82) return L.lumbar;
  return 0;
}

/** Bản đồ cơ quan dựng sẵn cho ca mẫu, thay cho mô hình học máy (vốn chỉ học trên người thật). */
export function phantomOrgans(v: Volume): OrganMap {
  const dims = v.dims.map((n, k) => Math.floor((n * v.spacing[k]) / 3)) as Vec3, labels = new Uint8Array(dims[0] * dims[1] * dims[2]);
  for (let z = 0, i = 0; z < dims[2]; z++) for (let y = 0; y < dims[1]; y++) for (let x = 0; x < dims[0]; x++, i++) labels[i] = phantomLabel(v.origin[0] + 3 * x, v.origin[1] + 3 * y, v.origin[2] + 3 * z);
  return { labels, dims, spacing: [3, 3, 3], origin: [...v.origin] };
}
