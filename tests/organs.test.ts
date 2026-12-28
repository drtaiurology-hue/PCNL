import { beforeAll, describe, expect, it } from 'vitest';
import { buildAnatomy, distanceAt, type Anatomy } from '../src/core/anatomy';
import { CONTRAST_HU, findLandmarks, kidneyHU, kidneyRegion, organAt, organVolume, ribLevel, segmentOrgans, sinusCentre, tiles, type OrganMap } from '../src/core/organs';
import { evaluatePath, scanAngles, suggestPaths } from '../src/core/path';
import { DEMO_CREST, DEMO_RIB12, DEMO_TARGET, makePhantom, phantomOrgans } from '../src/core/phantom';
import { kidneyStones } from '../src/core/stones';
import { len, sub, type Vec3, type Volume } from '../src/core/types';

let vol: Volume, a: Anatomy, m: OrganMap, seen: { lo: number; hi: number };
beforeAll(async () => {
  vol = makePhantom(); a = buildAnatomy(vol); seen = { lo: Infinity, hi: -Infinity };
  m = await segmentOrgans(vol, a, async (img, n) => { for (const v of img) { if (v < seen.lo) seen.lo = v; if (v > seen.hi) seen.hi = v; } return new Uint8Array(n ** 3); });
  m = phantomOrgans(vol);
}, 60000);

describe('đậm độ nhu mô thận', () => {
  it('phim không tiêm thuốc ở dưới ngưỡng; thận sáng lên 100 HU thì vượt ngưỡng; không có thận thì không kết luận', () => {
    expect(kidneyHU(vol, m)).toBeLessThan(CONTRAST_HU); const d = vol.data.map((h) => h + 100); expect(kidneyHU({ ...vol, data: d }, m)).toBeGreaterThan(CONTRAST_HU);
    expect(kidneyHU(vol, { ...m, labels: new Uint8Array(m.labels.length) })).toBeNaN();
  });
});

describe('khung chạy mô hình', () => {
  it('các khối phủ kín mọi lát và chồng nhau', () => { for (const n of [40, 128, 129, 200, 333, 500]) { const t = tiles(n); expect(t[0]).toBe(0); expect(t[t.length - 1] + 128).toBeGreaterThanOrEqual(n); for (let i = 1; i < t.length; i++) { expect(t[i] - t[i - 1]).toBeLessThanOrEqual(77); expect(t[i]).toBeGreaterThan(t[i - 1]); } } });
  it('ảnh vào được chuẩn hóa trong khoảng của mô hình', () => { expect(seen.lo).toBeCloseTo((-1003 + 54.6913) / 491.0236, 3); expect(seen.hi).toBeLessThanOrEqual((1548 + 54.6913) / 491.0236 + 1e-3); });
  it('lật trục vào và ra khớp nhau: điểm sáng đánh dấu trở về đúng vị trí cơ thể', async () => {
    const v = makePhantom(), mark: Vec3 = [-52, 24, 0], q = await segmentOrgans(v, a, async (img, n) => { const o = new Uint8Array(n ** 3); for (let i = 0; i < o.length; i++) if (img[i] > (1000 + 54.69) / 491.02) o[i] = 7; return o; });
    expect(organAt(q, mark)).toBe(7); expect(organAt(q, [-mark[0], mark[1], mark[2]])).toBe(0);
    let s = [0, 0, 0], n = 0; for (let i = 0; i < q.labels.length; i++) if (q.labels[i] === 7) { n++; s = [s[0] + (i % q.dims[0]), s[1] + (((i / q.dims[0]) | 0) % q.dims[1]), s[2] + ((i / (q.dims[0] * q.dims[1])) | 0)]; }
    expect(len(sub(s.map((k, j) => q.origin[j] + (k / n) * 3) as Vec3, mark))).toBeLessThan(2.5);
  }, 30000);
  it('mô hình nhận đúng hướng RAS: phía phải bệnh nhân ở chỉ số x lớn, phía trước ở chỉ số y lớn', async () => {
    let hit = [0, 0, 0]; await segmentOrgans(vol, a, async (img, n) => { let b = -9, k = 0; for (let i = 0; i < img.length; i++) if (img[i] > b) { b = img[i]; k = i; } if (b > 1.9 && !hit[0]) hit = [k % n, ((k / n) | 0) % n, 1]; return new Uint8Array(n ** 3); });
    expect(hit[0]).toBeGreaterThan(64); expect(hit[1]).toBeLessThan(64); // sỏi lớn nhất ở thận phải, nửa sau thân
  }, 30000);
});

describe('dùng bản đồ cơ quan', () => {
  it('đo thể tích thận và vùng thận gồm cả xoang thận', () => {
    const r = kidneyRegion(m, 'R')!; expect(organVolume(m, 'kidney_right')).toBeGreaterThan(130); expect(r.volume).toBeLessThan(165);
    const at = (p: Vec3) => { const q = p.map((v, k) => Math.round((v - m.origin[k]) / 3)); return r.hull[(q[2] * m.dims[1] + q[1]) * m.dims[0] + q[0]]; };
    expect(at([-47, 22, 0])).toBe(1); expect(at([-62, 25, 0])).toBe(1); expect(at([-15, 22, 0])).toBe(0);
  });
  it('không có thận trong trường chụp thì trả null', () => expect(kidneyRegion({ ...m, labels: new Uint8Array(m.labels.length) }, 'R')).toBeNull());
  it('tự đếm đúng 4 viên ở thận phải, 0 viên ở thận trái, không cần khoanh tay', () => {
    const r = kidneyStones(vol, m).stones.filter((s) => s.included); expect(r.length).toBe(4); expect(r.every((s) => s.side === 'R')).toBe(true);
  });
  it('tâm xoang thận nằm trong xoang', () => { const c = sinusCentre(m, 'R', DEMO_TARGET)!; expect(len(sub(c, [-47, 22, 0]))).toBeLessThan(16); });
  it('tìm được đầu xương sườn 12, đỉnh mào chậu và đường mỏm gai', () => {
    const f = findLandmarks(m); expect(len(sub(f.rib12.R!, DEMO_RIB12))).toBeLessThan(12); expect(Math.abs(f.crest.R![2] - DEMO_CREST[2])).toBeLessThan(6); expect(f.crest.L![0]).toBeGreaterThan(0); expect(Math.abs(f.midline!(0))).toBeLessThan(3);
  });
  it('phân biệt chọc dưới sườn 12, trên sườn 12 và trên sườn 11', () => {
    const t: Vec3 = [-65, 35, 20];
    expect(ribLevel(m, 'R', [-90, 80, -30], t)).toBe('below12'); expect(ribLevel(m, 'R', [-100, 72, 45], t)).toBe('above12'); expect(ribLevel(m, 'R', [-100, 72, 110], [-65, 35, 60])).toBe('above11');
  });
  it('coi gan, ruột đã nhận diện là vật cản', () => {
    const b = buildAnatomy(vol, [], DEMO_TARGET, m); expect(distanceAt(b, b.dLiver!, [-75, -20, 85])).toBe(0); expect(distanceAt(b, b.dGas, [-115, -20, 0])).toBeLessThan(3);
    const p = evaluatePath(vol, b, [-75, 10, 60], 60, 30, 'R')!; expect(p.violations.length).toBeGreaterThan(0);
  });
});

describe('bản đồ góc', () => {
  it('dung sai góc: lệch hướng trong phạm vi dung sai vẫn an toàn', () => {
    const b = buildAnatomy(vol, [], DEMO_TARGET, m), map = scanAngles(vol, b, DEMO_TARGET, 'R'), ok = map.cells.filter((c) => c.ok); expect(ok.length).toBeGreaterThan(20);
    const best = ok.reduce((x, y) => (y.tolerance > x.tolerance ? y : x)); expect(best.tolerance).toBeGreaterThan(5);
    for (let t = 0; t < 360; t += 45) { const r = Math.max(0, best.tolerance - 1), p = evaluatePath(vol, b, DEMO_TARGET, best.path!.axial + r * Math.cos((t * Math.PI) / 180), best.path!.cc + r * Math.sin((t * Math.PI) / 180), 'R'); expect(p && p.violations.length === 0, `hướng ${t}`).toBe(true); }
  });
  it('các đường đề xuất đều có dung sai và nằm trong giới hạn góc', () => {
    const b = buildAnatomy(vol, [], DEMO_TARGET, m), r = suggestPaths(vol, b, DEMO_TARGET, 'R'); expect(r.paths.length).toBeGreaterThan(0);
    for (const p of r.paths) { expect(p.tolerance).toBeGreaterThanOrEqual(0); expect(p.axial).toBeGreaterThanOrEqual(15); expect(p.axial).toBeLessThanOrEqual(70); expect(p.violations).toEqual([]); }
  });
});
