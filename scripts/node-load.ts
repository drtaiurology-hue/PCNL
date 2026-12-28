import { readdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { buildVolume, bytesSource, groupSeries, parseHeader, type Slice } from '../src/core/dicom';
import type { Vec3, Volume } from '../src/core/types';
/** Nạp một thư mục DICOM trong Node (dùng cho kiểm định). */
export async function loadDir(dir: string) {
  const files = readdirSync(dir).map((f) => bytesSource(f, readFileSync(join(dir, f))));
  const s = groupSeries((await Promise.all(files.map(parseHeader))).filter((x): x is Slice => !!x));
  return buildVolume(s[0]);
}

/** Bộ suy luận cho Node, cùng mã với trình duyệt. */
export async function nodeInfer() {
  const { createInfer } = await import('../src/core/infer');
  return createInfer(new Uint8Array(readFileSync('model/organs-3mm-int8.onnx')), new Uint8Array(readFileSync('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm')));
}
/** Nạp NIfTI (.nii.gz) và xoay về hệ LPS như Volume. */
export function loadNifti(file: string): Volume {
  const b = gunzipSync(readFileSync(file)), v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = [1, 2, 3].map((i) => v.getInt16(40 + 2 * i, true)), type = v.getInt16(70, true), off = v.getFloat32(108, true), sl = v.getFloat32(112, true) || 1, ic = v.getFloat32(116, true);
  const A = [0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => v.getFloat32(280 + 16 * r + 4 * c, true) * (r < 2 ? -1 : 1))); // RAS sang LPS
  const get = { 2: (i: number) => v.getUint8(off + i), 4: (i: number) => v.getInt16(off + 2 * i, true), 8: (i: number) => v.getInt32(off + 4 * i, true), 16: (i: number) => v.getFloat32(off + 4 * i, true), 256: (i: number) => v.getInt8(off + i), 512: (i: number) => v.getUint16(off + 2 * i, true), 64: (i: number) => v.getFloat64(off + 8 * i, true) }[type]!;
  const ax = [0, 1, 2].map((c) => { const a = A.map((r) => Math.abs(r[c])); return a.indexOf(Math.max(...a)); }), dims: Vec3 = [0, 0, 0], spacing: Vec3 = [0, 0, 0], origin: Vec3 = [0, 0, 0], sg = [0, 1, 2].map((c) => Math.sign(A[ax[c]][c]));
  for (let c = 0; c < 3; c++) { dims[ax[c]] = n[c]; spacing[ax[c]] = Math.hypot(A[0][c], A[1][c], A[2][c]); }
  for (let c = 0; c < 3; c++) origin[ax[c]] = A[ax[c]][3] + (sg[c] < 0 ? -(n[c] - 1) * spacing[ax[c]] : 0);
  const st = [1, dims[0], dims[0] * dims[1]], data = new Int16Array(n[0] * n[1] * n[2]);
  for (let k = 0, i = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let x = 0; x < n[0]; x++, i++) { let o = 0; [x, j, k].forEach((q, c) => { o += (sg[c] > 0 ? q : n[c] - 1 - q) * st[ax[c]]; }); data[o] = Math.round(get(i) * sl + ic); }
  return { data, dims, spacing, origin, warnings: [], meta: { patientPosition: 'HFS' } as Volume['meta'] };
}
