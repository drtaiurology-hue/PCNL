import { describe, expect, it } from 'vitest';
import { makePhantom, type Ball } from '../src/core/phantom';
import { meshVolume } from '../src/core/mesh';
import { segmentStones, summarize } from '../src/core/stones';
import type { Vec3 } from '../src/core/types';

const box = { min: [-28, -28, -28] as Vec3, max: [27, 27, 27] as Vec3 };
const ball = (c: Vec3, r: number, hu: number): Ball => ({ c, r: [r, r, r], hu });
const scan = (stones: Ball[], spacing: Vec3 = [0.7, 0.7, 1], noise = 20) => segmentStones(makePhantom({ bare: true, spacing, stones, noise }), box);

describe('tách và đo sỏi', () => {
  for (const hu of [400, 900, 1400]) for (const D of [4, 6, 10, 20])
    it(`viên cầu ${D} mm, ${hu} HU`, () => {
      const [s, ...rest] = scan([ball([1.3, -2.1, 0.4], D / 2, hu)]), truth = (Math.PI / 6) * D ** 3;
      expect(rest).toEqual([]);
      const err = (s.volume - truth) / truth;
      console.log(`D=${D} HU=${hu} V sai ${(err * 100).toFixed(1)}% lưới ${((meshVolume(s.mesh) / truth - 1) * 100).toFixed(1)}% D đo ${s.maxDiameter.toFixed(2)} ngưỡng ${s.threshold.toFixed(0)}`);
      expect(Math.abs(err)).toBeLessThan(D >= 6 ? 0.1 : 0.25);
      expect(Math.abs(s.maxDiameter - D)).toBeLessThan(1);
      expect(s.centroid[0]).toBeCloseTo(1.3, 0);
    });
  it('đếm hai viên sát nhau, một viên nhạt', () => {
    const s = scan([ball([-6, 0, 0], 5, 1200), ball([4, 0, 0], 3.5, 500)]); // hở 1,5 mm
    expect(s.length).toBe(2);
    expect(Math.abs(s[1].volume / ((4 / 3) * Math.PI * 3.5 ** 3) - 1)).toBeLessThan(0.2);
  });
  it('viên nhạt dính viên đậm: gộp thành một và không mất thể tích', () => {
    const s = scan([ball([4, 0, 0], 4, 500), ball([-4, 0, 0], 5, 1200)]);
    expect(s.length).toBe(1);
    const both = (4 / 3) * Math.PI * (125 + 64);
    expect(Math.abs(s[0].volume / both - 1)).toBeLessThan(0.15);
  });
  it('xương xuyên qua vùng khoanh không tính là sỏi', () => {
    const v = makePhantom({ bare: true, spacing: [1, 1, 1], stones: [ball([0, 0, 0], 4, 1000), { c: [18, 18, 0], r: [4, 4, 60], hu: 600 }] });
    const s = segmentStones(v, box);
    expect(s.map((x) => [x.id, x.touchesEdge, x.included])).toEqual([['S1', false, true], ['X1', true, false]]);
    expect(summarize(s).count).toBe(1);
  });
  it('nhiễu nặng, tương quan không gian như phim liều thấp: không sinh sỏi giả, vẫn đo đúng viên thật', () => {
    const v = makePhantom({ bare: true, spacing: [0.6, 0.6, 1], stones: [ball([5, 5, 5], 3, 700)], noise: 0 }), [nx, ny] = v.dims, n = v.data.length;
    let s = 1; const r = () => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 0x7fffffff - 0.5; };
    const w = Float32Array.from({ length: n }, () => r() + r() + r());
    for (let i = nx * ny; i < n - nx * ny - nx - 1; i++) v.data[i] += 115 * 0.5 * (w[i] + w[i + 1] + w[i + nx] + w[i + nx + 1]); // SD ~57 HU
    const f = segmentStones(v, box); expect(f.length).toBe(1); expect(Math.abs(f[0].volume / 113.1 - 1)).toBeLessThan(0.15);
  });
  it('chất đậm trong lòng đại tràng có hơi bị loại mặc định, sỏi thật thì không', () => {
    const v = makePhantom({ bare: true, stones: [ball([-12, 0, 0], 4, 900), ball([15, 5, 0], 9, -990), ball([15, 13, 0], 3, 800)] }), s = segmentStones(v, box);
    expect(s.map((x) => [x.id, x.nearGas, x.included])).toEqual([['S1', false, true], ['X1', true, false]]);
  });
  it('không có sỏi thì trả rỗng, kể cả khi nhiễu cao', () => expect(scan([], [0.7, 0.7, 1], 35)).toEqual([]));
  it('sỏi san hô nhiều nhánh vẫn là một viên', () => {
    const s = scan([ball([0, 0, 0], 7, 1100), { c: [9, 0, 6], r: [8, 3, 3], hu: 1000 }, { c: [-3, 9, -3], r: [3, 8, 3], hu: 900 }]);
    expect(s.length).toBe(1);
  });
});
