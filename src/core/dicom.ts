import { fixOrientation } from './orient';
import dicomParser from 'dicom-parser';
import { decodeFrame, isEncapsulated, type PixelInfo } from './codecs';
import { cross, deg, dot, type StudyMeta, type Vec3, type Volume } from './types';

export interface Source { name: string; size: number; read(start: number, end: number): Promise<Uint8Array> }
export const bytesSource = (name: string, b: Uint8Array): Source => ({ name, size: b.length, read: async (s, e) => b.subarray(s, e) });

export interface Slice {
  src: Source; ts: string; seriesUid: string; instance: number; acquisition: number;
  px: PixelInfo; rowSpacing: number; colSpacing: number; iop: number[]; ipp: Vec3;
  slope: number; intercept: number; padding: number | null; meta: StudyMeta;
}
export interface Series {
  key: string; slices: Slice[]; description: string; meta: StudyMeta; spacingZ: number; problems: string[]; notes: string[];
}

const HEAD = 131072;
const nums = (s: string | undefined) => (s ?? '').split('\\').map(Number);

function text(ds: dicomParser.DataSet, tag: string, utf8: boolean): string {
  const e = ds.elements[tag];
  if (!e || !e.length) return '';
  const b = ds.byteArray.subarray(e.dataOffset, e.dataOffset + e.length);
  return new TextDecoder(utf8 ? 'utf-8' : 'windows-1252').decode(b).replace(/\0/g, '').trim();
}

/** Đọc tiêu đề một file. Trả về null nếu không phải ảnh CT cắt ngang dùng được. */
export async function parseHeader(src: Source): Promise<Slice | null> {
  let ds: dicomParser.DataSet;
  const parse = (b: Uint8Array) => dicomParser.parseDicom(b, { untilTag: 'x7fe00010' });
  try { ds = parse(await src.read(0, Math.min(HEAD, src.size))); if (!ds.elements.x7fe00010 && src.size > HEAD) throw 0; }
  catch { try { ds = parse(await src.read(0, src.size)); } catch { return null; } }
  if (!ds.elements.x7fe00010) return null;
  if ((ds.string('x00080060') ?? '').trim() !== 'CT') return null;
  if (/LOCALIZER|SCOUT|TOPOGRAM/i.test(ds.string('x00080008') ?? '')) return null;
  const iop = nums(ds.string('x00200037')), ipp = nums(ds.string('x00200032')), ps = nums(ds.string('x00280030'));
  if (iop.length !== 6 || ipp.length !== 3 || ps.length !== 2 || [...iop, ...ipp, ...ps].some((n) => !Number.isFinite(n))) return null;
  const utf8 = /192/.test(ds.string('x00080005') ?? ''), t = (tag: string) => text(ds, tag, utf8);
  const px: PixelInfo = {
    rows: ds.uint16('x00280010')!, cols: ds.uint16('x00280011')!, bitsAllocated: ds.uint16('x00280100') ?? 16,
    bitsStored: ds.uint16('x00280101') ?? 16, signed: ds.uint16('x00280103') === 1, samples: ds.uint16('x00280002') ?? 1,
  };
  if (px.samples !== 1 || px.bitsAllocated !== 16) return null;
  const pad = ds.elements.x00280120 ? (px.signed ? ds.int16('x00280120') : ds.uint16('x00280120')) : null;
  return {
    src, ts: (ds.string('x00020010') ?? '1.2.840.10008.1.2').trim(), seriesUid: t('x0020000e'),
    instance: ds.intString('x00200013') ?? 0, acquisition: ds.intString('x00200012') ?? 0,
    px, rowSpacing: ps[0], colSpacing: ps[1], iop, ipp: ipp as Vec3,
    slope: ds.floatString('x00281053') ?? 1, intercept: ds.floatString('x00281052') ?? 0, padding: pad ?? null,
    meta: {
      patientName: t('x00100010').replace(/\^+/g, ' ').trim(), patientId: t('x00100020'), birthDate: t('x00100030'), sex: t('x00100040'),
      studyDate: t('x00080020'), seriesDescription: t('x0008103e'), seriesUid: t('x0020000e'), patientPosition: t('x00185100'),
      sliceThickness: ds.floatString('x00180050') ?? 0, kvp: t('x00180060'), kernel: t('x00181210'), contrast: t('x00180010'),
      synthetic: t('x00080070') === 'PCNL-PHANTOM' || undefined,
    },
  };
}

function groupBy<T, K>(a: T[], f: (t: T) => K): Map<K, T[]> {
  const m = new Map<K, T[]>();
  for (const t of a) { const k = f(t), g = m.get(k); if (g) g.push(t); else m.set(k, [t]); }
  return m;
}
const normal = (s: Slice): Vec3 => cross(s.iop.slice(0, 3) as Vec3, s.iop.slice(3, 6) as Vec3);
const depthOf = (s: Slice, n: Vec3) => dot(s.ipp, n);
const near = (a: number, b: number) => Math.abs(a - b) < 0.01;

/** Chia nhóm lát trùng vị trí (nhiều thì chụp gộp chung một series). */
function splitDuplicates(slices: Slice[]): Slice[][] {
  const n = normal(slices[0]);
  const dup = (a: Slice[]) => { const d = a.map((s) => depthOf(s, n)).sort((x, y) => x - y); return d.some((v, i) => i > 0 && near(v, d[i - 1])); };
  if (!dup(slices)) return [slices];
  const byAcq = groupBy(slices, (s) => s.acquisition);
  const out: Slice[][] = [];
  for (const g of byAcq.size > 1 ? byAcq.values() : [slices]) {
    if (!dup(g)) { out.push(g); continue; }
    const layers: Slice[][] = [], seen = new Map<string, number>();
    for (const s of [...g].sort((a, b) => a.instance - b.instance)) {
      const k = depthOf(s, n).toFixed(2), i = seen.get(k) ?? 0;
      seen.set(k, i + 1); (layers[i] ??= []).push(s);
    }
    out.push(...layers);
  }
  return out;
}

export function groupSeries(slices: Slice[]): Series[] {
  const groups = groupBy(slices, (s) => [s.seriesUid, s.px.rows, s.px.cols, s.colSpacing, s.iop.map((v) => v.toFixed(2))].join('|'));
  const out: Series[] = [];
  for (const [key, g] of groups) splitDuplicates(g).forEach((part, i, all) => out.push(describe(`${key}#${i}`, part, all.length > 1 ? ` (nhóm ${i + 1}/${all.length})` : '')));
  const score = (s: Series) => (s.problems.length ? 0 : 1e6) - (s.meta.contrast ? 1e5 : 0) - s.spacingZ * 1e4 + s.slices.length;
  return out.sort((a, b) => score(b) - score(a));
}

function describe(key: string, part: Slice[], suffix: string): Series {
  const n = normal(part[0]), slices = [...part].sort((a, b) => depthOf(a, n) - depthOf(b, n)), first = slices[0], m = first.meta;
  const gaps = slices.slice(1).map((s, i) => depthOf(s, n) - depthOf(slices[i], n));
  const dz = [...gaps].sort((a, b) => a - b)[gaps.length >> 1] ?? 0;
  const problems: string[] = [], notes: string[] = [];
  if (Math.abs(n[2]) < 0.9) problems.push('Không phải phim cắt ngang (axial). Hãy chọn series axial.');
  else {
    const r = first.iop.slice(0, 3), c = first.iop.slice(3, 6), last = slices[slices.length - 1];
    const off = (v: number[]) => deg(Math.acos(Math.min(1, Math.max(...v.map(Math.abs)) / (Math.hypot(...v) || 1))));
    const stack = last.ipp.map((v, i) => v - first.ipp[i]);
    const tilt = Math.max(off(r), off(c), slices.length > 1 ? off(stack) : 0);
    if (tilt > 2) problems.push(`Khung chụp nghiêng ${tilt.toFixed(1)}°. Góc đâm kim tính ra sẽ sai.`);
    else if (tilt > 0.3) notes.push(`Khung chụp nghiêng nhẹ ${tilt.toFixed(1)}°, góc có thể lệch tương ứng.`);
  }
  if (slices.length < 20) problems.push(`Chỉ có ${slices.length} lát cắt.`);
  const missing = gaps.filter((g) => Math.abs(g - dz) > Math.max(0.1, dz * 0.1));
  if (missing.length) problems.push(`Thiếu lát cắt hoặc khoảng cách lát không đều (${missing.length} vị trí).`);
  if (dz > 5) problems.push(`Khoảng cách lát ${dz.toFixed(1)} mm quá thưa.`);
  else if (Math.max(dz, m.sliceThickness) > 1.01) notes.push(`Lát cắt dày ${Math.max(dz, m.sliceThickness).toFixed(1)} mm. Nên dùng lát ≤ 1 mm vì lát dày làm giảm độ chính xác thể tích sỏi.`);
  if (m.contrast) notes.push('Phim có thuốc cản quang. Thuốc trong đài bể thận có đậm độ như sỏi: hãy đo sỏi trên thì không cản quang.');
  return { key, slices, description: (m.seriesDescription || 'Không có tên') + suffix, meta: m, spacingZ: dz, problems, notes };
}

function framePixels(ds: dicomParser.DataSet, ts: string): Uint8Array {
  const e = ds.elements.x7fe00010;
  if (!isEncapsulated(ts)) return ds.byteArray.subarray(e.dataOffset, e.dataOffset + e.length);
  if (e.basicOffsetTable?.length) return dicomParser.readEncapsulatedImageFrame(ds, e, 0);
  return dicomParser.readEncapsulatedPixelDataFromFragments(ds, e, 0, e.fragments!.length);
}

/** Dựng khối HU chuẩn hóa về hệ LPS từ một series. */
export async function buildVolume(series: Series, onProgress: (f: number) => void = () => {}): Promise<Volume> {
  if (series.problems.length) throw new Error(series.problems[0]);
  const { slices } = series, s0 = slices[0], { rows, cols } = s0.px;
  const axis = (v: number[]) => { const a = v.map(Math.abs), k = a.indexOf(Math.max(...a)); return { k, s: Math.sign(v[k]) }; };
  const r = axis(s0.iop.slice(0, 3)), c = axis(s0.iop.slice(3, 6)), up = normal(s0)[2] > 0;
  const dims: Vec3 = [0, 0, slices.length], spacing: Vec3 = [0, 0, series.spacingZ], origin: Vec3 = [0, 0, 0];
  dims[r.k] = cols; spacing[r.k] = s0.colSpacing; dims[c.k] = rows; spacing[c.k] = s0.rowSpacing;
  const ordered = up ? slices : [...slices].reverse(), p0 = ordered[0].ipp;
  origin[r.k] = r.s > 0 ? p0[r.k] : p0[r.k] - (cols - 1) * s0.colSpacing;
  origin[c.k] = c.s > 0 ? p0[c.k] : p0[c.k] - (rows - 1) * s0.rowSpacing;
  origin[2] = p0[2];
  const strideOf = (k: number) => (k === 0 ? 1 : dims[0]);
  const sr = r.s * strideOf(r.k), sc = c.s * strideOf(c.k), nxy = dims[0] * dims[1];
  const start = (r.s < 0 ? (cols - 1) * strideOf(r.k) : 0) + (c.s < 0 ? (rows - 1) * strideOf(c.k) : 0);
  const data = new Int16Array(nxy * slices.length);
  let done = 0, next = 0, beat = performance.now();
  const worker = async () => {
    while (next < ordered.length) {
      const z = next++, s = ordered[z];
      const ds = dicomParser.parseDicom(await s.src.read(0, s.src.size));
      const raw = await decodeFrame(s.ts, framePixels(ds, s.ts), s.px);
      for (let j = 0, i = 0; j < rows; j++) {
        let o = z * nxy + start + j * sc;
        for (let x = 0; x < cols; x++, i++, o += sr) {
          const h = raw[i] === s.padding ? -1024 : raw[i] * s.slope + s.intercept;
          data[o] = h < -1024 ? -1024 : h > 32767 ? 32767 : Math.round(h);
        }
      }
      onProgress(++done / ordered.length);
      if (performance.now() - beat > 40) { await new Promise((f) => setTimeout(f)); beat = performance.now(); }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return fixOrientation({ data, dims, spacing, origin, meta: series.meta, warnings: [...series.notes] });
}

export const isProne = (pos: string) => /P$/.test(pos);
export const isSupine = (pos: string) => /S$/.test(pos);
