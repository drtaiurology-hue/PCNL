import { describe, expect, it } from 'vitest';
import { bytesSource, buildVolume, parseHeader, groupSeries } from '../src/core/dicom';
import type { Volume } from '../src/core/types';
import { buildDicom } from '../src/pacs/jsondicom';
import { dicomwebOf, parseLink } from '../src/pacs/link';
import { getSeries, listSeries, multipart, syntaxOf, unpack, type Fetcher, type Reply } from '../src/pacs/web';
import { writeDicom } from './dicomwrite';

const U = '1.2.840.113619.2.55.3.1', SE = `${U}.7`, te = new TextEncoder();
const vol = (nz = 24): Volume => ({ data: Int16Array.from({ length: 8 * 6 * nz }, (_, i) => (i * 37) % 2000 - 1000), dims: [8, 6, nz], spacing: [0.8, 0.7, 1], origin: [-3, -2, 5] } as unknown as Volume);
const pack = (type: string, parts: Uint8Array[], nl = '') => { const b: number[] = [...te.encode(nl)]; for (const p of parts) { b.push(...te.encode(`--xYz\r\nContent-Type: ${type}\r\n\r\n`), ...p, 13, 10); } b.push(...te.encode('--xYz--')); return Uint8Array.from(b); };

describe('nhận dạng link PACS', () => {
  it('trang xem ảnh, DICOMweb, link tải và Orthanc', () => {
    expect(parseLink(`https://pacs.bv.vn/viewer?StudyInstanceUIDs=${U}`)).toMatchObject({ kind: 'page', study: U });
    expect(parseLink(`https://pacs.bv.vn/#/xem%3FstudyUID%3D${U}`)).toMatchObject({ kind: 'page', study: U });
    expect(parseLink(`https://pacs.bv.vn/dicom-web/studies/${U}/series/${SE}`)).toMatchObject({ kind: 'dicomweb', root: 'https://pacs.bv.vn/dicom-web', study: U, series: SE });
    expect(parseLink(`https://bv.vn/wado?requestType=WADO&studyUID=${U}&contentType=application/dicom`).kind).toBe('file');
    expect(parseLink('https://bv.vn/tai/ca.zip?token=1').kind).toBe('file');
    const id = '6deb3dce-3dd71360-cc4e2da7-b54136d9-6d5d2ae0';
    expect(parseLink(`http://10.0.0.5:8042/app/explorer.html#study?uuid=${id}`).files![0]).toBe(`http://10.0.0.5:8042/studies/${id}/archive`);
    expect(parseLink(`http://10.0.0.5:8042/app/explorer.html#series?uuid=${id}`).files).toHaveLength(2);
  });
  it('chữ thừa quanh link, thiếu http, và chữ không phải link', () => {
    expect(parseLink('Link phim: https://pacs.bv.vn/xem?id=5 nhé').url).toBe('https://pacs.bv.vn/xem?id=5');
    expect(parseLink('192.168.1.9:8080/xem').url).toBe('http://192.168.1.9:8080/xem'); expect(parseLink('pacs.bv.vn/xem').url).toBe('https://pacs.bv.vn/xem');
    for (const s of ['chào bạn', '', 'javascript:alert(1)', 'file:///C:/a.dcm', 'ftp://a.b/c']) expect(() => parseLink(s)).toThrow(/không phải đường link/);
  });
  it('gốc DICOMweb lấy từ yêu cầu của trình xem', () => {
    expect(dicomwebOf(`https://a.vn/api/rs/studies/${U}/series/${SE}/instances/${U}.9/frames/1`)).toEqual({ root: 'https://a.vn/api/rs', study: U, series: SE });
    expect(dicomwebOf(`https://a.vn/rs/series?StudyInstanceUID=${U}`)).toEqual({ root: 'https://a.vn/rs', study: U }); expect(dicomwebOf('https://a.vn/rs/studies?limit=101')).toBeNull();
  });
});

describe('gói tin DICOMweb', () => {
  const f = writeDicom(vol());
  it('tách multipart, kể cả khi có dòng trống ở đầu', () => {
    for (const nl of ['', '\r\n']) { const p = multipart(pack('application/dicom', f.slice(0, 3), nl)); expect(p).toHaveLength(3); p.forEach((x, i) => expect(x.data).toEqual(f[i])); }
    expect(unpack(pack('application/dicom', f.slice(0, 2))).dicom).toHaveLength(2); expect(unpack(te.encode('<html>Đăng nhập</html>'.repeat(20)))).toEqual({ dicom: [], zip: [] });
  });
  it('đọc đúng kiểu nén', () => expect(syntaxOf(f[0])).toBe('1.2.840.10008.1.2.1'));
});

/** PACS giả: trả lời theo chuẩn DICOMweb, có thể tắt từng chức năng. */
function server(v: Volume, o: { noInstance?: boolean; page?: number; count?: number; fail?: number; noQido?: boolean; login?: boolean } = {}) {
  const files = writeDicom(v, { seriesUid: SE }), [nx, ny, nz] = v.dims, calls: string[] = [];
  const meta = Array.from({ length: nz }, (_, z) => { const e = (vr: string, ...Value: unknown[]) => ({ vr, Value }); return {
    '00080008': e('CS', 'ORIGINAL', 'PRIMARY', 'AXIAL'), '00080018': e('UI', `${SE}.${z + 1}`), '00080060': e('CS', 'CT'), '0008103E': e('LO', 'Bụng không cản quang'), '00100010': e('PN', { Alphabetic: 'NGUYỄN^VĂN A' }), '00100020': e('LO', 'BN001'), '00180050': e('DS', 1), '00185100': e('CS', 'HFS'),
    '0020000E': e('UI', SE), '00200013': e('IS', z + 1), '00200032': e('DS', v.origin[0], v.origin[1], v.origin[2] + z), '00200037': e('DS', 1, 0, 0, 0, 1, 0), '00280002': e('US', 1), '00280010': e('US', ny), '00280011': e('US', nx), '00280030': e('DS', 0.7, 0.8), '00280100': e('US', 16), '00280101': e('US', 16), '00280102': e('US', 15), '00280103': e('US', 1), '00281052': e('DS', 0), '00281053': e('DS', 1) }; });
  const json = (x: unknown): Reply => ({ status: 200, type: 'application/dicom+json', body: te.encode(JSON.stringify(x)) }), no = (status: number): Reply => ({ status, type: '', body: new Uint8Array() });
  const f: Fetcher = async (url) => {
    calls.push(url); if (o.login) return no(401); const u = new URL(url), p = u.pathname, one = /instances\/[\d.]+\.(\d+)(\/frames\/1)?$/.exec(p);
    if (one) { const z = +one[1] - 1; if (z === o.fail) return no(500); if (one[2]) return { status: 200, type: 'multipart/related', body: pack('application/octet-stream', [new Uint8Array(v.data.slice(z * nx * ny, (z + 1) * nx * ny).buffer)]) }; return o.noInstance ? no(403) : { status: 200, type: 'multipart/related', body: pack('application/dicom', [files[z]]) }; }
    if (p.endsWith('/metadata')) return json(meta); if (o.noQido) return no(404);
    if (p.endsWith('/instances')) { const s = +u.searchParams.get('offset')!; return json(meta.slice(s, s + (o.page ?? 1000)).map((m) => ({ '00080018': m['00080018'] }))); }
    if (p.endsWith('/series')) return json([{ '0020000E': { Value: [SE] }, '00080060': { Value: ['CT'] }, '00201209': { Value: [o.count ?? nz] } }]); return no(404);
  };
  return { f, calls, w: { root: 'https://pacs.bv.vn/rs', study: U, headers: {} } };
}
async function pull(v: Volume, o: Parameters<typeof server>[1] = {}) {
  const s = server(v, o), list = await listSeries(s.f, s.w); expect(list).toHaveLength(1); const b = await getSeries(s.f, s.w, list[0], () => {}); return (await Promise.all(b.map((x, i) => parseHeader(bytesSource(String(i), x))))).map((x) => x!);
}
describe('lấy trọn chuỗi ảnh từ DICOMweb', () => {
  for (const [name, o] of [['nguyên file', {}], ['máy chủ chỉ cho điểm ảnh', { noInstance: true }], ['máy chủ trả từng trang 10 ảnh', { page: 10 }], ['không có chức năng tìm', { noQido: true }]] as const) it(name, async () => {
    const v = vol(), s = groupSeries(await pull(v, o)); expect(s).toHaveLength(1); expect(s[0].slices).toHaveLength(24); const r = await buildVolume(s[0]); expect(r.dims).toEqual(v.dims); expect(Array.from(r.data)).toEqual(Array.from(v.data)); r.spacing.forEach((x, i) => expect(x).toBeCloseTo(v.spacing[i], 5));
  });
  it('giữ tên tiếng Việt khi ghép từ siêu dữ liệu', async () => expect((await pull(vol(), { noInstance: true }))[0].meta).toMatchObject({ patientName: 'NGUYỄN VĂN A', patientId: 'BN001', seriesDescription: 'Bụng không cản quang' }));
  it('thiếu ảnh thì báo lỗi, không mở phim thiếu', async () => {
    await expect(pull(vol(), { count: 30 })).rejects.toThrow(/30 ảnh nhưng chỉ đưa danh sách 24/); await expect(pull(vol(), { fail: 9 })).rejects.toThrow(/Chỉ tải được \d+\/24 ảnh/); await expect(pull(vol(), { login: true })).rejects.toThrow(/chưa đăng nhập/);
  }, 15000);
  it('không nhận ra kiểu nén thì từ chối ghép', () => expect(() => buildDicom({ '00280010': { Value: [6] }, '00280011': { Value: [8] }, '00280100': { Value: [16] } }, new Uint8Array(20), 'application/octet-stream')).toThrow(/kiểu nén/));
});
