/** Quét một cặp CT nằm ngửa và nằm sấp: cơ quan, mốc, sỏi. npx vite-node scripts/scan-ctc.ts <mã> <thư mục ra> <thư mục DICOM ...> */
import { existsSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { buildAnatomy } from '../src/core/anatomy';
import { findLandmarks, ORGANS, organVolume, segmentOrgans } from '../src/core/organs';
import { kidneyStones } from '../src/core/stones';
import { downsample, toIndex } from '../src/core/volume';
import { loadDir, nodeInfer } from './node-load';
const [id, out, ...dirs] = process.argv.slice(2).filter((a) => !a.endsWith('.ts')), infer = await nodeInfer();
for (const dir of dirs) {
  const tag = `${id}_${dir.split('/').pop()}`; if (existsSync(`${out}/${tag}.json`)) continue;
  try {
    const t0 = performance.now(), v = await loadDir(dir), t1 = performance.now(), a = buildAnatomy(v), t2 = performance.now(), m = await segmentOrgans(v, a, infer), t3 = performance.now(), { stones, boxes } = kidneyStones(v, m), t4 = performance.now(), F = findLandmarks(m);
    const g = downsample(v, 1.4); writeFileSync(`${out}/${tag}.vol`, new Uint8Array(g.data.buffer)); writeFileSync(`${out}/${tag}.lab`, m.labels);
    const crops = Object.entries(boxes).map(([side, b]) => { // vùng thận nguyên độ phân giải, để chạy lại phép tách sỏi mà không phải tải lại
      const lo = toIndex(v, b!.min).map((q) => Math.max(0, Math.floor(q) - 3)), hi = toIndex(v, b!.max).map((q, k) => Math.min(v.dims[k] - 1, Math.ceil(q) + 3)), d = hi.map((h, k) => h - lo[k] + 1), c = new Int16Array(d[0] * d[1] * d[2]);
      for (let z = 0; z < d[2]; z++) for (let y = 0; y < d[1]; y++) { const p = lo[0] + v.dims[0] * (lo[1] + y + v.dims[1] * (lo[2] + z)); c.set(v.data.subarray(p, p + d[0]), (z * d[1] + y) * d[0]); }
      writeFileSync(`${out}/${tag}_${side}.raw.gz`, gzipSync(new Uint8Array(c.buffer), { level: 1 })); return { side, dims: d, origin: lo.map((q, k) => v.origin[k] + q * v.spacing[k]), box: b };
    });
    const inc = stones.filter((s) => s.included), P = 80;
    inc.slice(0, 12).forEach((s, k) => { // ảnh cắt ba mặt phẳng quanh từng viên để duyệt bằng mắt
      const c = toIndex(v, s.centroid).map(Math.round), px = new Int16Array(3 * P * P), h = P / 2, sz = 0.7;
      for (let pl = 0; pl < 3; pl++) for (let b = 0; b < P; b++) for (let e = 0; e < P; e++) { const d = pl === 0 ? [e - h, b - h, 0] : pl === 1 ? [e - h, 0, h - b] : [0, e - h, h - b], q = d.map((w, j) => c[j] + Math.round((w * sz) / v.spacing[j])); px[(pl * P + b) * P + e] = q.every((w, j) => w >= 0 && w < v.dims[j]) ? v.data[q[0] + v.dims[0] * (q[1] + v.dims[1] * q[2])] : -1024; }
      writeFileSync(`${out}/${tag}_${k}.crop`, new Uint8Array(px.buffer));
    });
    writeFileSync(`${out}/${tag}.json`, JSON.stringify({ id, crops, warn: v.warnings, pos: v.meta.patientPosition, dims: v.dims, spacing: v.spacing, kernel: v.meta.kernel, thick: v.meta.sliceThickness, grid: { dims: g.dims, spacing: g.spacing, origin: g.origin }, organ: { dims: m.dims, origin: m.origin }, vol: Object.fromEntries(ORGANS.map((o) => [o, +organVolume(m, o).toFixed(1)])), rib12: F.rib12, crest: F.crest, hasLung: a.hasLung,
      stones: stones.map((s) => ({ id: s.id, inc: s.included, side: s.side, v: +s.volume.toFixed(1), d: +s.maxDiameter.toFixed(1), hu: +s.refHU.toFixed(0), c: s.centroid.map((w) => +w.toFixed(1)), edge: s.touchesEdge, out: s.outside, gas: s.nearGas })).filter((s) => s.inc || s.v > 20), ms: [t1 - t0, t2 - t1, t3 - t2, t4 - t3].map(Math.round) }));
    console.log(tag, v.meta.patientPosition, v.warnings.length ? 'XOAY' : '', v.dims.join('x'), 'sỏi', inc.length, inc.slice(0, 5).map((s) => `${s.side}${s.volume.toFixed(0)}mm3/${s.refHU.toFixed(0)}`).join(' '), [t1 - t0, t2 - t1, t3 - t2, t4 - t3].map(Math.round).join('/'));
  } catch (e) { console.log(tag, 'LỖI', (e as Error).message); writeFileSync(`${out}/${tag}.json`, JSON.stringify({ id, error: (e as Error).message })); }
}
