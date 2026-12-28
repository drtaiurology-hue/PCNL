import { beforeAll, describe, expect, it } from 'vitest';
import { buildAnatomy, distanceTransform, spineAt, traceToSkin, type Anatomy } from '../src/core/anatomy';
import { evaluatePath, needleDirection, needleGeometry, shiftScenario, SHIFT_DEFAULTS, skinPosition, suggestPaths } from '../src/core/path';
import { DEMO_AXIS, DEMO_CREST, DEMO_RIB12, DEMO_TARGET, makePhantom } from '../src/core/phantom';
import { segmentStones } from '../src/core/stones';
import { add, len, mul, sub, type Vec3, type Volume } from '../src/core/types';

let vol: Volume, a: Anatomy;
beforeAll(() => {
  vol = makePhantom();
  const s = segmentStones(vol, { min: [-110, -20, -70], max: [-25, 65, 60] });
  a = buildAnatomy(vol, s.filter((x) => x.included).map((x) => x.voxels), DEMO_TARGET);
}, 60000);
/** Biên da giải tích của mô hình: elip 168 × 104 mm, lưng phẳng tại y = 94. */
const skinDepth = (p: Vec3, u: Vec3) => { let t = 0; while (((p[0] + u[0] * t) / 168) ** 2 + ((p[1] + u[1] * t) / 104) ** 2 < 1 && p[1] + u[1] * t < 94) t += 0.01; return t; };

describe('hình học kim', () => {
  it('góc dựng sẵn được tính lại đúng, đối xứng hai bên', () => {
    for (const side of ['R', 'L'] as const) for (const [ax, cc] of [[30, -10], [0, 0], [55, 25]]) {
      const target: Vec3 = [side === 'R' ? -60 : 60, 20, 5], g = needleGeometry(add(target, mul(needleDirection(ax, cc, side), -90)), target, side);
      expect(g.axial).toBeCloseTo(ax, 5); expect(g.cc).toBeCloseTo(cc, 5); expect(g.depth).toBeCloseTo(90, 5);
    }
  });
  it('điểm vào phía sau bên: thận phải thì da ở bên phải (x nhỏ hơn) và sau hơn đích', () => {
    const e = add([-60, 20, 0], mul(needleDirection(30, 0, 'R'), -80));
    expect(e[0]).toBeLessThan(-60); expect(e[1]).toBeGreaterThan(20);
    expect(add([60, 20, 0], mul(needleDirection(30, 0, 'L'), -80))[0]).toBeGreaterThan(60);
  });
  it('mũi kim hướng lên đầu khi điểm vào nằm phía chân', () => expect(needleGeometry([-90, 90, -40], [-60, 20, 0], 'R').cc).toBeGreaterThan(0));
  it('kịch bản dịch chuyển khớp lượng giác tính tay', () => {
    const r = shiftScenario([-60, 100, 0], [-60, 20, 0], 'R', SHIFT_DEFAULTS.R); // kim thẳng đứng 80 mm, đài lên 16,8 mm
    expect(r.geometry.cc).toBeCloseTo((Math.atan(16.8 / 80) * 180) / Math.PI, 4);
    expect(r.geometry.depth).toBeCloseTo(Math.hypot(80, 16.8), 4);
    expect(r.miss).toBeCloseTo(16.8, 4);
    const l = shiftScenario([60, 100, 0], [60, 20, 0], 'L', SHIFT_DEFAULTS.L);
    expect(l.geometry.depth).toBeCloseTo(87.5, 4); expect(l.miss).toBeCloseTo(0, 4);
  });
});

describe('giải phẫu và đường đâm trên mô hình', () => {
  it('bản đồ khoảng cách khớp với tính trực tiếp', () => {
    const d: Vec3 = [9, 8, 7], s: Vec3 = [2, 3, 4], m = new Uint8Array(504); m[3 + 9 * (2 + 8 * 1)] = 1; m[7 + 9 * (6 + 8 * 5)] = 1;
    const g = distanceTransform(m, d, s);
    for (let i = 0; i < 504; i++) { const x = i % 9, y = ((i / 9) | 0) % 8, z = (i / 72) | 0; expect(g[i]).toBeCloseTo(Math.min(Math.hypot((x - 3) * 2, (y - 2) * 3, (z - 1) * 4), Math.hypot((x - 7) * 2, (y - 6) * 3, (z - 5) * 4)), 3); }
  });
  it('độ sâu da sai không quá 1 mm, không nhầm bàn chụp thành da', () => {
    for (const [ax, cc] of [[0, 0], [20, 0], [30, 10], [45, -15], [70, 0], [90, 0]]) {
      const u = mul(needleDirection(ax, cc, 'R'), -1), h = traceToSkin(vol, a, DEMO_TARGET, u)!;
      expect(Math.abs(h.depth - skinDepth(DEMO_TARGET, u)), `${ax}/${cc}`).toBeLessThan(1);
    }
  });
  it('tìm đúng đường mỏm gai', () => { for (const z of [-60, 0, 60]) expect(Math.abs(spineAt(a, z))).toBeLessThan(2); });
  it('phân biệt phổi và khí đại tràng', () => { expect(a.hasLung).toBe(true); expect(a.hasGas).toBe(true); });
  it('đề xuất đường an toàn, xếp theo điểm, tránh xương và phổi', () => {
    const r = suggestPaths(vol, a, DEMO_TARGET, 'R', { axisPoint: DEMO_AXIS });
    expect(r.paths.length).toBeGreaterThan(0);
    for (const p of r.paths) {
      expect(p.clearance.bone).toBeGreaterThanOrEqual(5); expect(p.clearance.lung).toBeGreaterThanOrEqual(15);
      expect(p.entry[0]).toBeLessThan(DEMO_TARGET[0]); expect(p.entry[1]).toBeGreaterThan(DEMO_TARGET[1]);
      for (let t = 0; t < p.depth; t += 1) { const q = add(p.entry, mul(sub(p.target, p.entry), t / p.depth)); expect(vol.data[Math.round(q[0] + 190) + 380 * (Math.round(q[1] + 125) + 250 * Math.round(q[2] + 140))], 'không xuyên xương').toBeLessThan(300); }
    }
    expect(r.paths[0].axisDeviation!).toBeLessThan(35);
  });
  it('đường xuyên xương sườn 12 hoặc qua phổi bị đánh dấu vi phạm', () => {
    const rib: Vec3 = [-137 * Math.sin(0.6), 78 * Math.cos(0.6) + 4, 52 - 28 * 0.6];
    const p = evaluatePath(vol, a, add(rib, mul(needleDirection(30, 0, 'R'), 40)), 30, 0, 'R')!;
    expect(p.violations).toContain('bone'); expect(p.clearance.bone).toBeLessThan(2);
    expect(evaluatePath(vol, a, [-70, 30, 100], 30, 0, 'R')!.violations).toContain('lung');
    expect(suggestPaths(vol, a, [-62, 32, 40], 'R').rejected.bone).toBeGreaterThan(0);
  });
  it('nhắc khi hướng rộng chỗ hơn nằm ngoài giới hạn góc, và chỉ khi đó', () => {
    const all = suggestPaths(vol, a, DEMO_TARGET, 'R', { axisPoint: DEMO_AXIS, axialMin: -10, axialMax: 95, ccMax: 50 }); expect(all.wider).toBeNull();
    const best = all.map.cells.reduce((p, c) => (c.ok && c.tolerance > p.tolerance ? c : p)), far = best.path!.axial > 40 ? { axialMin: 0, axialMax: 10 } : { axialMin: 85, axialMax: 95 };
    const r = suggestPaths(vol, a, DEMO_TARGET, 'R', { axisPoint: DEMO_AXIS, ...far }); expect(r.wider!.tolerance!).toBeCloseTo(best.tolerance, 6); expect(r.wider!.axial < far.axialMin || r.wider!.axial > far.axialMax || Math.abs(r.wider!.cc) > 40).toBe(true); expect(r.wider!.violations).toEqual([]);
  });
  it('không có đường hợp lệ thì trả rỗng kèm số lần bị loại', () => {
    const r = suggestPaths(vol, a, DEMO_TARGET, 'R', { minBone: 500 });
    expect(r.paths).toEqual([]); expect(r.rejected.bone).toBe(r.tested);
  });
  it('da nằm ngoài trường chụp thì không trả số', () => {
    const cut: Volume = { ...vol, dims: [vol.dims[0], 150, vol.dims[2]], data: new Int16Array(380 * 150 * 300) };
    for (let z = 0; z < 300; z++) cut.data.set(vol.data.subarray(z * 380 * 250, z * 380 * 250 + 380 * 150), z * 380 * 150);
    const b = buildAnatomy(cut);
    expect(evaluatePath(cut, b, [-69, 10, -30], 10, 0, 'R')).toBeNull();
  });
  it('khoảng cách trên da tới đường giữa, sườn 12 và mào chậu', () => {
    const p = evaluatePath(vol, a, DEMO_TARGET, 30, 0, 'R')!, s = skinPosition(vol, a, p.entry, 'R', { rib12: DEMO_RIB12, crest: DEMO_CREST })!;
    expect(Math.abs(s.lateral + p.entry[0])).toBeLessThan(2);
    expect(s.arc!).toBeGreaterThanOrEqual(s.lateral - 0.5); expect(s.arc!).toBeLessThan(s.lateral * 1.2);
    expect(s.rib12!.cranial).toBeCloseTo(p.entry[2] - DEMO_RIB12[2], 5); expect(s.crest!.cranial).toBeGreaterThan(0);
    expect(len(sub(p.entry, p.target))).toBeCloseTo(p.depth, 6);
  });
});
