/** Cấy sỏi cầu biết trước thể tích vào nhu mô gan của CT thật (nhiễu thật), đo lại. npx vite-node scripts/validate-volume.ts <HU> <thư mục DICOM> (chạy song song mỗi mức HU một tiến trình) */
import { segmentStones } from '../src/core/stones';
import type { Vec3, Volume } from '../src/core/types';
import { toIndex } from '../src/core/volume';
import { loadDir } from './node-load';
const v = await loadDir(process.argv.at(-1)!), [nx, ny] = v.dims;
const stat = (c: Vec3, r: number) => { const i = toIndex(v, c).map(Math.round), R = v.spacing.map((s) => Math.round(r / s)); let a = 0, b = 0, n = 0; for (let z = -R[2]; z <= R[2]; z++) for (let y = -R[1]; y <= R[1]; y += 2) for (let x = -R[0]; x <= R[0]; x += 2) { const h = v.data[i[0] + x + nx * (i[1] + y + ny * (i[2] + z))]; a += h; b += h * h; n++; } a /= n; return { mean: a, sd: Math.sqrt(b / n - a * a) }; };
const spots: Vec3[] = [], sds: number[] = [];
for (let z = -540; z < -430; z += 16) for (let y = -270; y < -130; y += 16) for (let x = -110; x < -10; x += 16) { const s = stat([x, y, z], 7); if (s.mean > 35 && s.mean < 90 && s.sd < 60) { spots.push([x + 0.3 * Math.sin(x), y + 0.3 * Math.cos(y), z + 0.4 * Math.sin(z)]); sds.push(s.sd); } }
console.log('vị trí', spots.length, 'nhiễu SD trung vị', sds.sort((a, b) => a - b)[sds.length >> 1]?.toFixed(0), 'HU');
function implant(c: Vec3, r: number, hu: number): Volume { // trộn theo thể tích riêng phần và hàm trải điểm sigma 0,55 mm
  const d = v.data.slice(), i = toIndex(v, c).map(Math.round), R = v.spacing.map((s) => Math.ceil((r + 2.5) / s)), F = 0.35;
  for (let z = -R[2]; z <= R[2]; z++) for (let y = -R[1]; y <= R[1]; y++) for (let x = -R[0]; x <= R[0]; x++) {
    const p = [i[0] + x, i[1] + y, i[2] + z].map((q, k) => v.origin[k] + q * v.spacing[k] - c[k]); if (Math.hypot(...p) > r + 2.5) continue;
    let a = 0, w = 0; for (let e = -4; e <= 4; e++) for (let f = -4; f <= 4; f++) for (let g = -4; g <= 4; g++) { const q = [e * F, f * F, g * F], u = Math.exp(-(q[0] ** 2 + q[1] ** 2 + q[2] ** 2) / (2 * 0.55 ** 2)); w += u; if (Math.hypot(p[0] + q[0], p[1] + q[1], p[2] + q[2]) <= r) a += u; }
    const j = i[0] + x + nx * (i[1] + y + ny * (i[2] + z)); a /= w; d[j] = Math.round(d[j] * (1 - a) + (hu + (d[j] - 50)) * a); // giữ nguyên nhiễu trong lòng sỏi
  }
  return { ...v, data: d };
}
const box = (c: Vec3, h = 14) => ({ min: c.map((q) => q - h) as Vec3, max: c.map((q) => q + h) as Vec3 });
const low = spots.map((c) => segmentStones(v, box(c)).filter((s) => !s.touchesEdge && s.meanHU < 300)).filter((s) => s.length);
const clean = spots.filter((c) => segmentStones(v, box(c)).length === 0);
console.log('hộp không có sỏi cho kết quả rỗng:', clean.length, '/', spots.length, '| hộp có đốm nghi do nhiễu (< 300 HU, không chạm biên):', low.length);
for (const hu of [+process.argv.at(-2)!]) for (const D of [3, 4, 5, 6, 8, 12]) {
  const T = (Math.PI / 6) * D ** 3, e: number[] = []; let found = 0, extra = 0;
  const use = clean.filter((_, i) => i % Math.ceil(clean.length / 12) === 0);
  for (const c of use) { const s = segmentStones(implant(c, D / 2, hu), box(c)); if (s.length) { found++; e.push(s[0].volume / T - 1); } if (s.length > 1) extra++; }
  const m = e.reduce((a, b) => a + b, 0) / e.length, sd = Math.sqrt(e.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, e.length - 1));
  console.log(`${hu} HU, ${D} mm: thấy ${found}/${use.length}, thừa ${extra}, sai thể tích ${(m * 100).toFixed(0)} ± ${(sd * 100).toFixed(0)} %`);
}
