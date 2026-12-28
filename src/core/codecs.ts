import { Decoder } from 'jpeg-lossless-decoder-js';

export interface PixelInfo { rows: number; cols: number; bitsAllocated: number; bitsStored: number; signed: boolean; samples: number }

const TS = {
  implicit: '1.2.840.10008.1.2', explicit: '1.2.840.10008.1.2.1', deflated: '1.2.840.10008.1.2.1.99', big: '1.2.840.10008.1.2.2',
  rle: '1.2.840.10008.1.2.5', jll: ['1.2.840.10008.1.2.4.57', '1.2.840.10008.1.2.4.70'],
  jls: ['1.2.840.10008.1.2.4.80', '1.2.840.10008.1.2.4.81'], j2k: ['1.2.840.10008.1.2.4.90', '1.2.840.10008.1.2.4.91'],
};
export const isEncapsulated = (ts: string) => ts === TS.rle || TS.jll.includes(ts) || TS.jls.includes(ts) || TS.j2k.includes(ts) || ts.startsWith('1.2.840.10008.1.2.4');

/** Kiểu nén mà phần mềm giải được. */
export const canDecode = (ts: string) => [TS.implicit, TS.explicit, TS.deflated, TS.big, TS.rle, ...TS.jll, ...TS.jls, ...TS.j2k].includes(ts);

let jls: Promise<any> | undefined, j2k: Promise<any> | undefined;
const loadJls = () => (jls ??= import('@cornerstonejs/codec-charls/decode' as string).then((m: any) => (m.default ?? m)()));
const loadJ2k = () => (j2k ??= import('@cornerstonejs/codec-openjpeg/decode' as string).then((m: any) => (m.default ?? m)()));

function rle(src: Uint8Array, count: number): Int16Array | Uint16Array {
  const dv = new DataView(src.buffer, src.byteOffset, src.byteLength), segs = dv.getUint32(0, true);
  if (segs !== 2) throw new Error('Ảnh nén RLE không phải 16 bit.');
  const out = new Uint8Array(count * 2);
  for (let s = 0; s < 2; s++) {
    let i = dv.getUint32(4 + 4 * s, true), o = 1 - s; // đoạn đầu là byte cao
    const end = s + 1 < segs ? dv.getUint32(8 + 4 * s, true) : src.length;
    while (i < end && o < out.length) {
      const n = dv.getInt8(i++);
      if (n >= 0) for (let k = 0; k <= n; k++, o += 2) out[o] = src[i++];
      else if (n !== -128) { const b = src[i++]; for (let k = 0; k <= -n; k++, o += 2) out[o] = b; }
    }
  }
  return new Uint16Array(out.buffer);
}

function emscripten(lib: any, cls: string, src: Uint8Array): Uint16Array {
  const d = new lib[cls]();
  try { d.getEncodedBuffer(src.length).set(src); d.decode(); const b: Uint8Array = d.getDecodedBuffer(); return new Uint16Array(b.slice().buffer); }
  finally { d.delete(); }
}

/** Giải nén một khung ảnh CT thành mẫu 16 bit thô (chưa áp Rescale). */
export async function decodeFrame(ts: string, bytes: Uint8Array, info: PixelInfo): Promise<Int16Array | Uint16Array> {
  const n = info.rows * info.cols;
  let raw: Uint16Array;
  if (ts === TS.rle) raw = rle(bytes, n) as Uint16Array;
  else if (TS.jll.includes(ts)) {
    const b = new Uint8Array(bytes); // sao chép: Buffer.slice của Node chỉ trả về khung nhìn
    raw = new Uint16Array(new Decoder().decompress(b.buffer, 0, b.byteLength) as ArrayBuffer);
  } else if (TS.jls.includes(ts)) raw = emscripten(await loadJls(), 'JpegLSDecoder', bytes);
  else if (TS.j2k.includes(ts)) raw = emscripten(await loadJ2k(), 'J2KDecoder', bytes);
  else if (isEncapsulated(ts)) throw new Error(`Kiểu nén ảnh chưa hỗ trợ (${ts}). Hãy xuất lại phim ở dạng không nén hoặc JPEG Lossless.`);
  else {
    const b = new Uint8Array(bytes.subarray(0, n * 2)); // sao chép, luôn căn từ byte 0
    if (ts === TS.big) for (let i = 0; i + 1 < b.length; i += 2) { const t = b[i]; b[i] = b[i + 1]; b[i + 1] = t; }
    raw = new Uint16Array(b.buffer);
  }
  if (raw.length < n) throw new Error('Dữ liệu điểm ảnh bị thiếu.');
  // Chuẩn hóa về BitsStored, mở rộng dấu nếu cần.
  const shift = 16 - info.bitsStored;
  if (info.signed) { const s = new Int16Array(n); for (let i = 0; i < n; i++) s[i] = ((raw[i] << shift) << 16 >> 16) >> shift; return s; }
  if (shift > 0) { const mask = (1 << info.bitsStored) - 1; for (let i = 0; i < n; i++) raw[i] &= mask; }
  return raw.length === n ? raw : raw.subarray(0, n);
}
