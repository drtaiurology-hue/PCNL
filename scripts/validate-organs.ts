/** Dice và mốc xương trên các ca có nhãn chuẩn: npx vite-node scripts/validate-organs.ts <thư mục có im/ và ma/> <ca1,ca2,...> <ra.json> */
import { writeFileSync } from 'node:fs';
import { buildAnatomy } from '../src/core/anatomy';
import { findLandmarks, L, ORGANS, segmentOrgans, type OrganMap } from '../src/core/organs';
import { loadNifti, nodeInfer } from './node-load';
import { GROUPS } from './groups';
const [dir, cases, out] = process.argv.slice(-3), infer = await nodeInfer(), res: any = {};
const lut = new Uint8Array(256); GROUPS.forEach((g, i) => g.forEach((l) => (lut[l] = i + 1)));
for (const c of cases.split(',')) {
  const v = loadNifti(`${dir}/im/${c}.nii.gz`), g = loadNifti(`${dir}/ma/${c}.nii.gz`), t0 = performance.now(), a = buildAnatomy(v), t1 = performance.now(), m = await segmentOrgans(v, a, infer), t2 = performance.now();
  // Dice ở lưới 1,5 mm của nhãn chuẩn; điểm rơi đúng giữa hai ô thì làm tròn về số chẵn để không lệch hệ thống về một phía.
  const even = (w: number) => { const r = Math.round(w); return Math.abs(w - Math.trunc(w)) === 0.5 && r % 2 ? r - 1 : r; };
  const n = ORGANS.length + 1, both = new Float64Array(n), A = new Float64Array(n), B = new Float64Array(n), [nx, ny, nz] = g.dims;
  const near = [0, 1, 2].map((k) => Int32Array.from({ length: g.dims[k] }, (_, i) => { const w = even(+((g.origin[k] + i * g.spacing[k] - m.origin[k]) / 3).toFixed(3)); return w < 0 || w >= m.dims[k] ? -1 : w; }));
  for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) { const q = lut[g.data[i]], X = near[0][x], Y = near[1][y], Z = near[2][z], p = X < 0 || Y < 0 || Z < 0 ? 0 : m.labels[(Z * m.dims[1] + Y) * m.dims[0] + X]; A[p]++; B[q]++; if (p === q) both[p]++; }
  writeFileSync(out.replace(/\.json$/, `_${c}.lab`), m.labels);
  // Mốc từ nhãn chuẩn: dựng OrganMap 3 mm từ nhãn tham chiếu rồi tìm mốc bằng cùng thuật toán.
  const ref: OrganMap = { ...m, labels: new Uint8Array(m.labels.length) };
  for (let i = 0; i < ref.labels.length; i++) { const q = [i % m.dims[0], ((i / m.dims[0]) | 0) % m.dims[1], (i / (m.dims[0] * m.dims[1])) | 0].map((w, k) => Math.round((m.origin[k] + 3 * w - g.origin[k]) / g.spacing[k])); if (q.every((w, k) => w >= 0 && w < g.dims[k])) ref.labels[i] = lut[g.data[q[0] + nx * (q[1] + ny * q[2])]]; }
  const F = findLandmarks(m), R = findLandmarks(ref), dist = (p?: number[], q?: number[]) => (p && q ? Math.hypot(...p.map((w, k) => w - q[k])) : p ? -2 : q ? -1 : null);
  res[c] = { map: { dims: m.dims, origin: m.origin }, dice: Object.fromEntries(ORGANS.map((o) => [o, B[L[o]] > 500 ? (2 * both[L[o]]) / (A[L[o]] + B[L[o]]) : null])), vol: Object.fromEntries(ORGANS.map((o) => [o, [A[L[o]], B[L[o]]].map((w) => (w * g.spacing[0] * g.spacing[1] * g.spacing[2]) / 1000)])), rib12: ['R', 'L'].map((s) => dist(F.rib12[s as 'R'], R.rib12[s as 'R'])), crest: ['R', 'L'].map((s) => dist(F.crest[s as 'R'], R.crest[s as 'R'])), ms: [t1 - t0, t2 - t1] };
  writeFileSync(out, JSON.stringify(res)); console.log(c, m.dims.join('x'), Math.round(t2 - t1), 'ms');
}
