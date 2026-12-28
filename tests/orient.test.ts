import { describe, expect, it } from 'vitest';
import { checkOrientation, fixOrientation } from '../src/core/orient';
import { makePhantom } from '../src/core/phantom';
import type { Volume } from '../src/core/types';

const small = () => makePhantom({ spacing: [2, 2, 2] });
function turn(v: Volume, fx: boolean, fy: boolean, fz: boolean): Volume {
  const [nx, ny, nz] = v.dims, out = new Int16Array(v.data.length);
  for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) out[(fx ? nx - 1 - x : x) + nx * ((fy ? ny - 1 - y : y) + ny * (fz ? nz - 1 - z : z))] = v.data[i];
  return { ...v, data: out, warnings: [], meta: { ...v.meta } };
}
describe('tư thế ghi sai trong phim', { timeout: 30000 }, () => {
  it('phim đúng tư thế thì giữ nguyên, không cảnh báo', () => { const v = small(), c = checkOrientation(v), before = v.data.slice(); expect(c).toEqual({ spine: 1, lung: 1 }); fixOrientation(v); expect(v.warnings).toEqual([]); expect(v.data).toEqual(before); });
  it.each([['ngửa/sấp', true, true, false, 'HFP'], ['đầu/chân', true, false, true, 'FFS'], ['cả hai', false, true, true, 'FFP']] as const)('khai sai %s: xoay lại đúng từng điểm ảnh và cảnh báo', (_, fx, fy, fz, pos) => {
    const v = small(), t = turn(v, fx, fy, fz); fixOrientation(t);
    expect(t.data).toEqual(v.data); expect(t.meta.patientPosition).toBe(pos); expect(t.warnings[0]).toMatch(/đối chiếu bên/); expect(/đổi chỗ/.test(t.warnings[0])).toBe(fx);
  });
  it('vùng cắt hẹp không có phổi: không kết luận chiều đầu–chân', () => { const v = makePhantom({ spacing: [2, 2, 2], origin: [-190, -125, -100], dims: [190, 125, 70] }); expect(checkOrientation(v)).toEqual({ spine: 1, lung: 0 }); });
});
