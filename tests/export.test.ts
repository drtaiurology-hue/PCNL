import { describe, expect, it } from 'vitest';
import { meshVolume } from '../src/core/mesh';
import { kidneyRegion, organIndex, L } from '../src/core/organs';
import { makePhantom, phantomOrgans } from '../src/core/phantom';
import { kidneyStones, summarize } from '../src/core/stones';
import type { Vec3 } from '../src/core/types';
import { meshesStl, parsePlan, stonesCsv, type PlanFile } from '../src/ui/export';

const vol = makePhantom(), organs = phantomOrgans(vol), found = kidneyStones(vol, organs).stones, stones = found.filter((s) => s.included);

describe('xuất bảng sỏi và mô hình in 3D', () => {
  it('CSV: đủ dòng, đủ cột, dấu phẩy thập phân, tổng thể tích khớp', async () => {
    const buf = new Uint8Array(await stonesCsv(found).arrayBuffer()); expect([...buf.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const rows = new TextDecoder().decode(buf).trim().split('\r\n').map((r) => r.split(';')); expect(rows.length).toBe(found.length + 1); expect(rows.every((r) => r.length === rows[0].length)).toBe(true);
    const total = rows.slice(1).filter((r) => r[2] === 'có').reduce((a, r) => a + parseFloat(r[3].replace(',', '.')), 0); expect(Math.abs(total - summarize(found).volume)).toBeLessThan(0.05 * found.length);
    expect(rows.slice(1).every((r) => !/\./.test(r[3]))).toBe(true);
  });
  it('STL: đúng độ dài, thể tích khép kín bằng lưới gốc, pháp tuyến hướng ra ngoài', async () => {
    const b = await meshesStl(stones.map((s) => s.mesh)).arrayBuffer(), v = new DataView(b), n = v.getUint32(80, true); expect(b.byteLength).toBe(84 + 50 * n); let sum = 0;
    for (let t = 0; t < n; t++) { const f = (k: number) => v.getFloat32(84 + 50 * t + 4 * k, true), p = [0, 1, 2].map((q) => [f(3 + 3 * q), f(4 + 3 * q), f(5 + 3 * q)]); sum += (p[0][0] * (p[1][1] * p[2][2] - p[1][2] * p[2][1]) - p[0][1] * (p[1][0] * p[2][2] - p[1][2] * p[2][0]) + p[0][2] * (p[1][0] * p[2][1] - p[1][1] * p[2][0])) / 6; }
    const truth = stones.reduce((a, s) => a + meshVolume(s.mesh), 0); expect(sum / truth).toBeCloseTo(1, 3);
  });
});

describe('file kế hoạch', () => {
  const plan: PlanFile = { app: 'pcnl-planner', version: 1, series: '1.2.3', side: 'L', supine: true, marks: { target: [1, 2, 3] }, needle: { axial: 30, cc: -5 }, limits: { axMin: '15' }, posture: { roll: 5, pitch: -3 }, shift: { cranial: 1, ventral: 2, medial: 3 }, box: { min: [0, 0, 0], max: [9, 9, 9] }, excluded: [[4, 5, 6]], added: [], note: 'ghi chú', score: { obstruction: 'severe', calyces: '3' } };
  it('lưu rồi mở lại giữ nguyên mọi mục', () => expect(parsePlan(JSON.stringify(plan), '1.2.3')).toEqual(plan));
  it('không nhận file của phim khác, file hỏng hoặc file lạ', () => { expect(() => parsePlan(JSON.stringify(plan), '9.9')).toThrow(/phim khác/); expect(() => parsePlan('{', '1.2.3')).toThrow(/không đọc được/); expect(() => parsePlan('{"a":1}', '1.2.3')).toThrow(/không phải/); expect(() => parsePlan('null', '1.2.3')).toThrow(/không phải/); });
  it('bỏ các giá trị sai kiểu thay vì đưa vào tính toán', () => {
    const p = parsePlan(JSON.stringify({ ...plan, marks: { target: [1, 'x', 3], rib12: [1, 2, 3] }, needle: { axial: 'a', cc: 1 }, posture: { roll: 'z' }, excluded: [[1, 2], [1, 2, 3]], score: { calyces: '99' }, limits: { axMin: 'abc', axMax: '70' } }), '1.2.3');
    expect(p.marks).toEqual({ rib12: [1, 2, 3] }); expect(p.needle).toBeNull(); expect(p.posture).toEqual({ roll: 0, pitch: 0 }); expect(p.excluded).toEqual([[1, 2, 3]]); expect(p.score).toEqual({ obstruction: 'mild', calyces: '1-2' }); expect(p.limits).toEqual({ axMax: '70' });
  });
});

describe('thuốc cản quang trong ruột sát thận', () => {
  it('khối đậm có ruột kề bên không được tính, các viên khác giữ nguyên', () => {
    const s = stones.reduce((a, b) => (a.volume < b.volume ? a : b)), m = { ...organs, labels: organs.labels.slice() }, c = s.centroid;
    for (let z = -6; z <= 6; z += 3) for (let y = -6; y <= 6; y += 3) m.labels[organIndex(m, [c[0] + 3, c[1] + y, c[2] + z] as Vec3)] = L.colon;
    const r = kidneyStones(vol, m).stones, hit = r.find((x) => Math.hypot(...x.centroid.map((v, k) => v - c[k])) < 1)!;
    expect(hit.nearGas).toBe(true); expect(hit.included).toBe(false); expect(r.filter((x) => x.included).length).toBe(stones.length - 1);
  });
});

describe('cấu trúc nhô ra khỏi thận', () => {
  const ball = (c: Vec3) => { // cấy một khối cầu 8 mm, 800 HU
    const v = { ...vol, data: vol.data.slice() }, [nx, ny, nz] = v.dims;
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) if (Math.hypot(v.origin[0] + x * v.spacing[0] - c[0], v.origin[1] + y * v.spacing[1] - c[1], v.origin[2] + z * v.spacing[2] - c[2]) < 4) v.data[x + nx * (y + ny * z)] = 800;
    return kidneyStones(v, organs).stones.find((s) => Math.hypot(...s.centroid.map((w, k) => w - c[k])) < 3);
  };
  // Mép ngoài cùng và mép trong cùng của vùng thận trái trên lát qua giữa thận.
  const r = kidneyRegion(organs, 'L')!, [ox, oy] = organs.dims, z = Math.round(((r.min[2] + r.max[2]) / 2 - organs.origin[2]) / 3), edge = (dir: 1 | -1): Vec3 => { let best = -1; for (let i = z * ox * oy; i < (z + 1) * ox * oy; i++) if (r.mask[i] && (best < 0 || ((i % ox) - (best % ox)) * dir > 0)) best = i; return [organs.origin[0] + (best % ox) * 3, organs.origin[1] + (((best / ox) | 0) % oy) * 3, organs.origin[2] + z * 3]; };
  it('nhô ra phía ngoài thì để nghi ngờ, không tính', () => { const s = ball(edge(1))!; expect(s.protrudes || s.outside).toBe(true); expect(s.included).toBe(false); });
  it('nhô ra phía rốn thận như sỏi bể thận thì vẫn tính', () => { const e = edge(-1), s = ball([e[0] + 1, e[1], e[2]])!; expect(s.protrudes).toBe(false); expect(s.included).toBe(true); });
});
