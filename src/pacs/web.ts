import { gunzipSync } from 'fflate';
import { canDecode } from '../core/codecs';
import { buildDicom } from './jsondicom';

export interface Reply { status: number; type: string; body: Uint8Array }
/** Tải một địa chỉ. Có hai cách: ngay trên trang này, hoặc qua cửa sổ PACS đã đăng nhập (capture.ts). */
export type Fetcher = (url: string, headers: Record<string, string>) => Promise<Reply>;

const find = (b: Uint8Array, p: Uint8Array, from: number): number => { for (let i = b.indexOf(p[0], from); i >= 0 && i + p.length <= b.length; i = b.indexOf(p[0], i + 1)) { let k = 1; while (k < p.length && b[i + k] === p[k]) k++; if (k === p.length) return i; } return -1; };
const enc = new TextEncoder(), dec = new TextDecoder('latin1');

/** Tách gói multipart/related. Dấu ngăn lấy từ dòng đầu của chính gói, vì tiêu đề đôi khi bị máy chủ trung gian sửa. */
export function multipart(b: Uint8Array): { type: string; data: Uint8Array }[] {
  let p = 0; while (p < b.length && (b[p] === 13 || b[p] === 10)) p++;
  const e = b.indexOf(10, p); if (b[p] !== 45 || b[p + 1] !== 45 || e < 0 || e - p > 200) return [];
  const mark = enc.encode('\r\n' + dec.decode(b.subarray(p, e)).trimEnd()), out: { type: string; data: Uint8Array }[] = [];
  for (let at = e + 1; at < b.length;) {
    const h = find(b, enc.encode('\r\n\r\n'), at - 2); if (h < 0) break; // -2: phần không có tiêu đề nào
    const start = h + 4, head = dec.decode(b.subarray(at, Math.max(at, h))), size = +(/content-length:\s*(\d+)/i.exec(head)?.[1] ?? NaN);
    let end = Number.isFinite(size) && find(b.subarray(start + size, start + size + mark.length), mark, 0) === 0 ? start + size : find(b, mark, start); if (end < 0) end = b.length;
    out.push({ type: (/content-type:\s*([^\r\n]+)/i.exec(head)?.[1] ?? '').trim(), data: b.subarray(start, end) });
    const n = end + mark.length; if (b[n] === 45 && b[n + 1] === 45) break; const nl = b.indexOf(10, n); if (nl < 0) break; at = nl + 1;
  }
  return out;
}
export const isDicom = (b: Uint8Array) => b.length > 132 && b[128] === 68 && b[129] === 73 && b[130] === 67 && b[131] === 77;
/** Kiểu nén (Transfer Syntax UID) ghi ở phần đầu file. */
export const syntaxOf = (b: Uint8Array) => { const i = find(b.subarray(0, 2000), Uint8Array.of(2, 0, 0x10, 0, 85, 73), 132); return i < 0 ? '1.2.840.10008.1.2' : dec.decode(b.subarray(i + 8, i + 8 + b[i + 6])).replace(/\0+$/, ''); };
export const isZip = (b: Uint8Array) => b.length > 100 && b[0] === 80 && b[1] === 75 && b[2] === 3 && b[3] === 4;
/** Tìm file DICOM hoặc .zip trong một phản hồi bất kỳ. */
export function unpack(b: Uint8Array): { dicom: Uint8Array[]; zip: Uint8Array[] } {
  if (isDicom(b)) return { dicom: [b], zip: [] };
  if (isZip(b)) return { dicom: [], zip: [b] };
  if (b[0] === 0x1f && b[1] === 0x8b && b.length < 5e7) { try { const g = gunzipSync(b); if (isDicom(g) || isZip(g)) return unpack(g); } catch { /* không phải gzip nguyên vẹn */ } }
  const parts = multipart(b).map((p) => p.data); return { dicom: parts.filter(isDicom), zip: parts.filter(isZip) };
}

export interface SeriesInfo { uid: string; description: string; modality: string; count: number | null }
export interface WebStudy { root: string; study: string; headers: Record<string, string> }
type Json = Record<string, { vr?: string; Value?: any[]; InlineBinary?: string }>;
const val = (o: Json, tag: string) => o[tag]?.Value?.[0], JSON_TYPE = { Accept: 'application/dicom+json' };
async function json(f: Fetcher, w: WebStudy, path: string): Promise<Json[]> {
  const r = await f(`${w.root}/studies/${w.study}${path}`, { ...w.headers, ...JSON_TYPE }); if (r.status === 204) return [];
  if (r.status !== 200) throw new PacsError(r.status); try { const j = JSON.parse(new TextDecoder().decode(r.body)); return Array.isArray(j) ? j : []; } catch { throw new PacsError(-1); }
}
export class PacsError extends Error {
  constructor(readonly status: number, text?: string) { super(text ?? (status === 401 || status === 403 ? 'PACS từ chối: chưa đăng nhập, hoặc tài khoản không có quyền tải ca này.' : status === 404 ? 'PACS không có ca chụp này, hoặc link đã hết hạn.' : status === -1 ? 'PACS trả về một trang web thay vì ảnh, thường do chưa đăng nhập.' : `PACS báo lỗi ${status}.`)); }
}

export async function listSeries(f: Fetcher, w: WebStudy): Promise<SeriesInfo[]> {
  const get = (path: string) => json(f, w, path); let a: Json[] = [];
  try { a = await get('/series?includefield=0008103E&includefield=00201209'); } catch (e) { if (e instanceof PacsError && [401, 403].includes(e.status)) throw e; }
  if (a.length) return a.map((o) => ({ uid: String(val(o, '0020000E') ?? ''), description: String(val(o, '0008103E') ?? ''), modality: String(val(o, '00080060') ?? ''), count: Number(val(o, '00201209')) || null })).filter((s) => s.uid);
  const m = new Map<string, SeriesInfo>(); // máy chủ không hỗ trợ tìm theo chuỗi ảnh: đọc siêu dữ liệu cả ca
  for (const o of await get('/metadata')) { const uid = String(val(o, '0020000E') ?? ''), s = m.get(uid); if (s) s.count!++; else if (uid) m.set(uid, { uid, description: String(val(o, '0008103E') ?? ''), modality: String(val(o, '00080060') ?? ''), count: 1 }); }
  return [...m.values()];
}

/** UID mọi ảnh của chuỗi. Máy chủ có thể cắt bớt mỗi lần hỏi, nên hỏi tiếp cho tới khi không còn ảnh mới. */
async function listInstances(f: Fetcher, w: WebStudy, s: SeriesInfo): Promise<string[]> {
  const ids = new Set<string>();
  try { for (;;) { const n = ids.size; for (const o of await json(f, w, `/series/${s.uid}/instances?limit=1000&offset=${n}`)) { const u = val(o, '00080018'); if (u) ids.add(String(u)); } if (ids.size === n || ids.size === s.count) break; } } catch (e) { if (!ids.size && e instanceof PacsError && [401, 403].includes(e.status)) throw e; }
  if (!ids.size || (s.count && ids.size < s.count)) for (const o of await json(f, w, `/series/${s.uid}/metadata`)) { const u = val(o, '00080018'); if (u) ids.add(String(u)); }
  if (s.count && ids.size && ids.size < s.count) throw new Error(`PACS báo chuỗi này có ${s.count} ảnh nhưng chỉ đưa danh sách ${ids.size} ảnh.`);
  return [...ids];
}

const ACCEPT = ['multipart/related; type="application/dicom"; transfer-syntax=*', 'multipart/related; type="application/dicom"', 'application/dicom'];
/**
 * Tải trọn một chuỗi ảnh. Thử lần lượt: lấy nguyên file DICOM; nếu máy chủ không cho thì lấy điểm ảnh và siêu dữ liệu rồi ghép lại.
 * Thiếu dù một ảnh cũng báo lỗi: thiếu lát ở hai đầu chuỗi thì các bước sau không tự phát hiện được.
 */
export async function getSeries(f: Fetcher, w: WebStudy, s: SeriesInfo, tick: (done: number, all: number) => void, stopped: () => boolean = () => false): Promise<Uint8Array[]> {
  const ids = await listInstances(f, w, s); if (!ids.length) throw new Error('Chuỗi ảnh này không có ảnh nào trên PACS.');
  const base = `${w.root}/studies/${w.study}/series/${s.uid}`, whole = (accept: string) => async (id: string) => { const r = await f(`${base}/instances/${id}`, { ...w.headers, Accept: accept }); if (r.status !== 200) throw new PacsError(r.status); const d = unpack(r.body).dicom[0]; if (!d) throw new PacsError(-1); if (!canDecode(syntaxOf(d))) throw new Error(`PACS gửi ảnh nén kiểu ${syntaxOf(d)}, phần mềm chưa đọc được.`); return d; };
  let meta: Map<string, Json> | null = null;
  const frames = async (id: string) => {
    meta ??= new Map((await json(f, w, `/series/${s.uid}/metadata`)).map((o) => [String(val(o, '00080018')), o])); const o = meta.get(id); if (!o) throw new PacsError(404);
    let r = await f(`${base}/instances/${id}/frames/1`, { ...w.headers, Accept: 'multipart/related; type="application/octet-stream"; transfer-syntax=*' }); if (r.status === 406 || r.status === 400) r = await f(`${base}/instances/${id}/frames/1`, { ...w.headers, Accept: 'multipart/related; type="application/octet-stream"' });
    if (r.status !== 200) throw new PacsError(r.status); const p = multipart(r.body)[0] ?? { type: r.type, data: r.body }; return buildDicom(o, p.data, p.type);
  };
  let way: ((id: string) => Promise<Uint8Array>) | null = null, last: unknown; const out: Uint8Array[] = new Array(ids.length);
  for (const t of [...ACCEPT.map(whole), frames]) { try { out[0] = await t(ids[0]); way = t; break; } catch (e) { last = e; } }
  if (!way) throw last; let next = 1, done = 1; tick(done, ids.length);
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < ids.length && !stopped()) { const i = next++; for (let k = 0; ; k++) { try { out[i] = await way!(ids[i]); break; } catch (e) { if (k === 2) { next = Infinity; throw new Error(`Chỉ tải được ${done}/${ids.length} ảnh rồi bị ngắt. ${(e as Error).message}`); } await new Promise((r) => setTimeout(r, 500 * (k + 1))); } } tick(++done, ids.length); }
  }));
  return stopped() ? [] : out;
}
