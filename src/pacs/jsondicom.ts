/** Ghép một file DICOM (Explicit VR Little Endian) từ siêu dữ liệu DICOM JSON và điểm ảnh của một khung hình. */
type Json = Record<string, { vr?: string; Value?: any[] }>;
/** Các mục mà bộ đọc phim (core/dicom.ts) cần, theo thứ tự tăng dần. */
const TAGS = ['00080005', '00080008', '00080016', '00080018', '00080020', '00080060', '0008103E', '00100010', '00100020', '00100030', '00100040', '00180010', '00180050', '00180060', '00181210', '00185100', '0020000D', '0020000E', '00200011', '00200012', '00200013', '00200032', '00200037', '00280002', '00280004', '00280010', '00280011', '00280030', '00280100', '00280101', '00280102', '00280103', '00280120', '00281050', '00281051', '00281052', '00281053'];
const cat = (p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((a, b) => a + b.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
function element(tag: string, vr: string, v: Uint8Array, undefinedLength = false): Uint8Array {
  const long = /^(OB|OW|UN|UT|SQ)$/.test(vr), h = new DataView(new ArrayBuffer(long ? 12 : 8)); h.setUint16(0, parseInt(tag.slice(0, 4), 16), true); h.setUint16(2, parseInt(tag.slice(4), 16), true); h.setUint8(4, vr.charCodeAt(0)); h.setUint8(5, vr.charCodeAt(1));
  if (long) h.setUint32(8, undefinedLength ? 0xffffffff : v.length, true); else h.setUint16(6, v.length, true); return cat([new Uint8Array(h.buffer), v]);
}
const str = (s: string, vr: string) => { const b = new TextEncoder().encode(s); return b.length % 2 ? Uint8Array.from([...b, vr === 'UI' ? 0 : 32]) : b; };
const item = (b: Uint8Array) => { const h = new DataView(new ArrayBuffer(8)); h.setUint16(0, 0xfffe, true); h.setUint16(2, 0xe000, true); h.setUint32(4, b.length, true); return cat([new Uint8Array(h.buffer), b]); };
const RAW = '1.2.840.10008.1.2.1', BY_MIME: [RegExp, string][] = [[/image\/(x-)?jls/i, '1.2.840.10008.1.2.4.80'], [/image\/jp2/i, '1.2.840.10008.1.2.4.90'], [/image\/jpeg/i, '1.2.840.10008.1.2.4.70'], [/image\/(x-)?dicom-rle/i, '1.2.840.10008.1.2.5']];

export function buildDicom(meta: Json, frame: Uint8Array, type: string): Uint8Array {
  const g = (t: string) => meta[t]?.Value, raw = Number(g('00280010')?.[0]) * Number(g('00280011')?.[0]) * (Number(g('00280100')?.[0]) / 8), given = /transfer-syntax="?([0-9.]+)/i.exec(type)?.[1];
  // Đủ đúng số byte của ảnh chưa nén thì là ảnh thô, bất kể máy chủ ghi gì.
  const ts = frame.length === raw || frame.length === raw + 1 ? RAW : given && given !== RAW && given !== '1.2.840.10008.1.2' ? given : BY_MIME.find(([r]) => r.test(type))?.[1] ?? String(g('00083002')?.[0] ?? '');
  if (!ts || (ts === RAW && frame.length < raw)) throw new Error('Không nhận ra kiểu nén ảnh mà PACS gửi về.');
  const body = TAGS.flatMap((t) => {
    const e = meta[t], v = t === '00080005' ? ['ISO_IR 192'] : e?.Value; if (!v?.length) return []; const vr = t === '00280120' ? (Number(g('00280103')?.[0]) ? 'SS' : 'US') : e?.vr ?? 'CS';
    if (vr === 'US' || vr === 'SS') return [element(t, vr, new Uint8Array(Int16Array.from(v, Number).buffer))];
    return [element(t, vr, str(v.map((x) => (vr === 'PN' ? x?.Alphabetic ?? '' : x ?? '')).join('\\'), vr))];
  });
  const even = frame.length % 2 ? cat([frame, new Uint8Array(1)]) : frame, px = ts === RAW ? element('7FE00010', 'OW', even.subarray(0, raw + (raw % 2))) : element('7FE00010', 'OB', cat([item(new Uint8Array(0)), item(even), Uint8Array.from([0xfe, 0xff, 0xdd, 0xe0, 0, 0, 0, 0])]), true);
  const t = element('00020010', 'UI', str(ts, 'UI')), n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, t.length, true);
  return cat([new Uint8Array(128), new TextEncoder().encode('DICM'), element('00020000', 'UL', n), t, ...body, px]);
}
