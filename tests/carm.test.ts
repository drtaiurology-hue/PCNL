import { describe, expect, it } from 'vitest';
import { CARM, carmAngles, carmView, detectorPoint, FLAT, project, tableAngles, toBody, toTable } from '../src/core/carm';
import { needleDirection } from '../src/core/path';
import { stoneScore } from '../src/core/score';
import { add, dot, len, mul, sub, type Vec3 } from '../src/core/types';

const sides = ['R', 'L'] as const, angles = [[0, 0], [30, 0], [40, 37], [15, -40], [70, 20], [-10, 5]], postures = [FLAT, { roll: 12, pitch: 0 }, { roll: 0, pitch: -9 }, { roll: -7, pitch: 14 }];

describe('C-arm di động', () => {
  it('ngắm dọc kim: điểm vào da và đích chồng lên nhau ở tâm ảnh, ở mọi tư thế thân', () => {
    for (const side of sides) for (const [ax, cc] of angles) for (const p of postures) {
      const target: Vec3 = [side === 'R' ? -60 : 60, 20, 5], entry = add(target, mul(needleDirection(ax, cc, side), -95));
      const t = tableAngles(ax, cc, side, p), c = carmAngles(t.axial, t.cc), v = carmView(c.orbital, c.tilt, side, p, target);
      for (const q of [entry, target, add(entry, mul(sub(entry, target), 0.5))]) for (const k of project(v, q)) expect(Math.abs(k), `${side} ${ax}/${cc}`).toBeLessThan(1e-6);
    }
  });
  it('khác góc của kim khi kim chếch cả hai phương: 40°/37° cho xoay 30,9° và nghiêng 44,5°', () => {
    const c = carmAngles(40, 37); expect(c.orbital).toBeCloseTo(30.88, 1); expect(c.tilt).toBeCloseTo(44.53, 1);
    expect(carmAngles(30, 0)).toEqual({ orbital: expect.closeTo(30, 6), tilt: expect.closeTo(0, 6) });
  });
  it('ảnh trước–sau: đầu ở trên, bên phải bệnh nhân ở bên phải ảnh, đầu thu ở phía lưng', () => {
    const v = carmView(0, 0, 'R', FLAT, [0, 0, 0]);
    expect(project(v, [0, 0, 10])[1]).toBeGreaterThan(0); expect(project(v, [-10, 0, 0])[0]).toBeGreaterThan(0); expect(v.source[1]).toBeLessThan(0);
    expect(project(v, [-10, 0, 0])[0]).toBeCloseTo((10 * CARM.sourceToDetector) / CARM.sourceToIso, 6);
  });
  it('dấu của góc: xoay dương thì đầu thu sang phía thận, nghiêng dương thì đầu thu về phía chân', () => {
    expect(carmView(30, 0, 'R', FLAT, [0, 0, 0]).normal[0]).toBeLessThan(0); expect(carmView(30, 0, 'L', FLAT, [0, 0, 0]).normal[0]).toBeGreaterThan(0);
    expect(carmView(0, 20, 'R', FLAT, [0, 0, 0]).normal[2]).toBeLessThan(0);
  });
  it('điểm trên đầu thu chiếu ngược đúng chỗ, ba trục vuông góc', () => {
    const v = carmView(33, -21, 'L', { roll: 8, pitch: 5 }, [40, 10, -7]), p = project(v, detectorPoint(v, 37, -52));
    expect(p[0]).toBeCloseTo(37, 6); expect(p[1]).toBeCloseTo(-52, 6);
    for (const [a, b] of [[v.normal, v.up], [v.normal, v.right], [v.up, v.right]]) expect(Math.abs(dot(a, b))).toBeLessThan(1e-9);
    expect(len(v.up)).toBeCloseTo(1, 9);
  });
});

describe('tư thế thân trên bàn', () => {
  it('kê cao bên thận 10° làm kim dựng thêm 10°; tư thế giống phim thì góc giữ nguyên', () => {
    for (const s of sides) { expect(tableAngles(30, 0, s, { roll: 10, pitch: 0 }).axial).toBeCloseTo(20, 6); expect(tableAngles(30, -12, s, FLAT).cc).toBeCloseTo(-12, 6); }
  });
  it('phía đầu cao hơn 10° làm kim thẳng đứng của phim hướng lên đầu 10°', () => expect(tableAngles(0, 0, 'R', { roll: 0, pitch: 10 }).cc).toBeCloseTo(10, 6));
  it('cách đo tư thế: khi C-arm thấy đốt sống thẳng trước–sau thì roll = độ xoay ra xa thận, pitch = độ nghiêng về phía chân', () => {
    for (const s of sides) for (const p of postures) { const n = carmView(-p.roll, p.pitch, s, p, [0, 0, 0]).normal; expect(n[0]).toBeCloseTo(0, 9); expect(n[1]).toBeCloseTo(1, 9); }
  });
  it('đổi hệ cơ thể sang bàn rồi ngược lại không đổi véc-tơ, không đổi độ dài', () => {
    for (const s of sides) for (const p of postures) { const v: Vec3 = [3, -4, 12], w = toBody(toTable(v, s, p), s, p); expect(len(toTable(v, s, p))).toBeCloseTo(13, 9); for (let k = 0; k < 3; k++) expect(w[k]).toBeCloseTo(v[k], 9); }
  });
});

describe('thang điểm S.T.O.N.E.', () => {
  it('nhỏ nhất 5, lớn nhất 13', () => { expect(stoneScore(120, 80, 'mild', '1-2', 700).total).toBe(5); expect(stoneScore(2500, 130, 'severe', 'staghorn', 1300).total).toBe(13); });
  it('đúng tại các ngưỡng', () => {
    expect([399, 400, 799, 800, 1599, 1600].map((a) => stoneScore(a, 100, 'mild', '3', 950).size)).toEqual([1, 2, 2, 3, 3, 4]);
    expect([100, 101].map((t) => stoneScore(1, t, 'mild', '3', 1).tract)).toEqual([1, 2]); expect([950, 951].map((h) => stoneScore(1, 1, 'mild', '3', h).essence)).toEqual([1, 2]);
  });
});
