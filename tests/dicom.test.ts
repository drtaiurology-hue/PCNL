import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeFrame } from '../src/core/codecs';
import { createRequire } from 'node:module';
import { buildVolume, bytesSource, groupSeries, parseHeader, type Slice } from '../src/core/dicom';
import { makePhantom } from '../src/core/phantom';
import { sample } from '../src/core/volume';
import { writeDicom, type WriteOpts } from './dicomwrite';

const vol = makePhantom({ bare: true, dims: [40, 32, 24], spacing: [0.8, 0.9, 1], stones: [{ c: [-15, -20, -20], r: [4, 4, 4], hu: 900 }] });
const load = async (sets: WriteOpts[], keep: (i: number) => boolean = () => true) => {
  const files = sets.flatMap((o) => writeDicom(vol, o).filter((_, i) => keep(i)));
  files.sort(() => Math.random() - 0.5);
  return groupSeries((await Promise.all(files.map((b, i) => parseHeader(bytesSource(String(i), b))))).filter((s): s is Slice => !!s));
};
const require = createRequire(import.meta.url);

describe('đọc DICOM', () => {
  for (const position of ['HFS', 'HFP', 'FFS', 'FFP'])
    it(`giữ đúng trái/phải, trước/sau, đầu/chân với phim ${position} xáo trộn lát`, async () => {
      const [s] = await load([{ position }]);
      expect(s.problems).toEqual([]);
      const v = await buildVolume(s);
      expect(v.dims).toEqual(vol.dims);
      v.origin.forEach((o, k) => expect(o).toBeCloseTo(vol.origin[k], 3));
      expect(v.data).toEqual(vol.data);
      expect(sample(v, -15, -20, -20)).toBeGreaterThan(800);
      expect(v.meta.patientName).toBe('NGUYEN VAN A');
    });
  it('áp dụng Rescale và chặn dưới −1024', async () => {
    const v = await buildVolume((await load([{ offset: 1024 }]))[0]);
    expect(v.data).toEqual(vol.data);
  });
  it('đọc đúng khi dữ liệu nằm giữa vùng nhớ lớn (Buffer của Node)', async () => {
    const wrap = (b: Uint8Array) => { const big = Buffer.alloc(b.length + 208); big.set(b, 208); return big.subarray(208); };
    const h = (await Promise.all(writeDicom(vol).map((b, i) => parseHeader(bytesSource(String(i), wrap(b)))))) as Slice[];
    expect((await buildVolume(groupSeries(h)[0])).data).toEqual(vol.data);
  });
  it('báo thiếu lát cắt và không dựng khối', async () => {
    const [s] = await load([{}], (i) => i !== 10);
    expect(s.problems[0]).toMatch(/Thiếu lát cắt/);
    await expect(buildVolume(s)).rejects.toThrow(/Thiếu lát/);
  });
  it('tách hai thì chụp trùng vị trí trong một series', async () => {
    const g = await load([{ acquisition: 1 }, { acquisition: 2, offset: 0 }]);
    expect(g.map((s) => s.slices.length)).toEqual([24, 24]);
    expect(new Set(g[0].slices.map((s) => s.acquisition)).size).toBe(1);
  });
  it('từ chối phim không phải axial và khung nghiêng', async () => {
    expect((await load([{ iop: [1, 0, 0, 0, 0, -1] }]))[0].problems.join()).toMatch(/axial/);
    const a = 0.1;
    expect((await load([{ iop: [1, 0, 0, 0, Math.cos(a), Math.sin(a)].map((x) => +x.toFixed(6)) }]))[0].problems.join()).toMatch(/nghiêng/);
  });
  it('cảnh báo phim có cản quang', async () => expect((await load([{ contrast: 'OMNIPAQUE' }]))[0].notes.join()).toMatch(/cản quang/));
  it('bỏ qua file rác', async () => expect(await parseHeader(bytesSource('x', new Uint8Array(500)))).toBeNull());

  it('giải nén JPEG Lossless (.70) đúng từng điểm', async () => {
    const raw = new Uint16Array(readFileSync('tests/fixtures/ljpeg.raw').buffer.slice(0) as ArrayBuffer, 0, 64 * 48);
    const out = await decodeFrame('1.2.840.10008.1.2.4.70', new Uint8Array(readFileSync('tests/fixtures/ljpeg.jpg')), { rows: 48, cols: 64, bitsAllocated: 16, bitsStored: 16, signed: false, samples: 1 });
    expect(Array.from(out)).toEqual(Array.from(raw));
  });
  it('giải nén JPEG 2000, JPEG-LS, RLE đúng từng điểm', async () => {
    const j2k = await require('@cornerstonejs/codec-openjpeg')(), jls = await require('@cornerstonejs/codec-charls')();
    const info = (rows: number, cols: number) => ({ width: cols, height: rows, bitsPerSample: 16, componentCount: 1, isSigned: true, allowedLossyError: 0 });
    const run = (lib: any, cls: string, prep = (_: any) => {}) => (raw: Int16Array, rows: number, cols: number) => {
      const e = new lib[cls](); e.getDecodedBuffer(info(rows, cols)).set(new Uint8Array(raw.buffer)); prep(e); e.encode(); return new Uint8Array(e.getEncodedBuffer()).slice();
    };
    const rle = (raw: Int16Array) => {
      const b = new Uint8Array(raw.buffer), segs = [1, 0].map((k) => { const o: number[] = []; for (let i = k; i < b.length; i += 2) o.push(0, b[i]); return o; });
      const h = new DataView(new ArrayBuffer(64)); h.setUint32(0, 2, true); h.setUint32(4, 64, true); h.setUint32(8, 64 + segs[0].length, true);
      return Uint8Array.from([...new Uint8Array(h.buffer), ...segs[0], ...segs[1]]);
    };
    for (const [ts, encode] of [['1.2.840.10008.1.2.4.90', run(j2k, 'J2KEncoder', (e) => e.setQuality(true, 0))], ['1.2.840.10008.1.2.4.80', run(jls, 'JpegLSEncoder', (e) => e.setNearLossless(0))], ['1.2.840.10008.1.2.5', rle]] as const) {
      const v = await buildVolume((await load([{ ts, encode }]))[0]);
      expect(v.data, ts).toEqual(vol.data);
    }
  });
});
