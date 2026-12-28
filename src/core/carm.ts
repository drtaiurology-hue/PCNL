import { needleDirection, needleGeometry } from './path';
import { add, cross, deg, dot, mul, rad, sub, type Side, type Vec3 } from './types';

/**
 * Tư thế thân trên bàn mổ so với lúc chụp CT (độ).
 * roll: + = bên thận cần chọc cao hơn. pitch: + = phía đầu cao hơn phía chân.
 */
export interface Posture { roll: number; pitch: number }
export const FLAT: Posture = { roll: 0, pitch: 0 };
const out = (side: Side) => (side === 'R' ? -1 : 1); // chiều x hướng ra ngoài của bên thận

/** Đổi véc-tơ từ hệ cơ thể (LPS) sang hệ bàn mổ: x sang trái bệnh nhân, y lên trần, z về phía đầu bàn. */
export function toTable(v: Vec3, side: Side, p: Posture): Vec3 {
  const s = out(side), r = rad(p.roll), t = rad(p.pitch), a = v[0] * s, a1 = a * Math.cos(r) - v[1] * Math.sin(r), u1 = a * Math.sin(r) + v[1] * Math.cos(r);
  return [a1 * s, v[2] * Math.sin(t) + u1 * Math.cos(t), v[2] * Math.cos(t) - u1 * Math.sin(t)];
}
/** Phép ngược của toTable. */
export function toBody(v: Vec3, side: Side, p: Posture): Vec3 {
  const s = out(side), r = rad(p.roll), t = rad(p.pitch), z = v[2] * Math.cos(t) + v[1] * Math.sin(t), u1 = v[1] * Math.cos(t) - v[2] * Math.sin(t), a1 = v[0] * s;
  return [(a1 * Math.cos(r) + u1 * Math.sin(r)) * s, u1 * Math.cos(r) - a1 * Math.sin(r), z];
}
/** Góc kim theo bàn mổ sau khi chỉnh tư thế thân. */
export function tableAngles(axial: number, cc: number, side: Side, p: Posture): { axial: number; cc: number; fromTable: number } {
  return needleGeometry([0, 0, 0], toTable(needleDirection(axial, cc, side), side, p), side);
}

/**
 * Góc C-arm di động (đứng ngang bàn) để tia trung tâm trùng trục kim, đầu thu phía trên lưng.
 * Cung C nghiêng quanh trục ngang trước, rồi trượt trong mặt phẳng đã nghiêng, nên hai góc này KHÁC góc ngang và góc đầu–chân của kim.
 * orbital: + = đầu thu xoay sang phía thận. tilt: + = đầu thu nghiêng về phía chân. Đầu vào là góc kim theo bàn mổ.
 */
export function carmAngles(axial: number, cc: number): { orbital: number; tilt: number } {
  const x = Math.cos(rad(cc)) * Math.sin(rad(axial)), y = Math.cos(rad(cc)) * Math.cos(rad(axial)), z = Math.sin(rad(cc));
  return { orbital: deg(Math.asin(Math.max(-1, Math.min(1, x)))), tilt: deg(Math.atan2(z, y)) };
}

/** C-arm mô phỏng: khoảng cách bóng–tâm và bóng–đầu thu (mm) điển hình của máy di động. */
export const CARM = { sourceToIso: 650, sourceToDetector: 1000, field: 300 };
export interface CarmView { iso: Vec3; source: Vec3; /** Từ bóng tới đầu thu. */ normal: Vec3; right: Vec3; up: Vec3 }

/** Vị trí bóng và trục ảnh trong hệ cơ thể. Ảnh nhìn từ phía đầu thu xuống lưng: đầu bệnh nhân ở trên, bên phải bệnh nhân ở bên phải. */
export function carmView(orbital: number, tilt: number, side: Side, p: Posture, iso: Vec3): CarmView {
  const s = out(side), a = rad(orbital), b = rad(tilt);
  const n: Vec3 = [Math.sin(a) * s, Math.cos(a) * Math.cos(b), -Math.cos(a) * Math.sin(b)], up: Vec3 = [0, Math.sin(b), Math.cos(b)];
  const N = toBody(n, side, p), U = toBody(up, side, p);
  return { iso, normal: N, up: U, right: cross(U, N), source: sub(iso, mul(N, CARM.sourceToIso)) };
}
/** Tọa độ trên đầu thu (mm, tính từ tâm; y+ lên trên). */
export function project(v: CarmView, p: Vec3): [number, number] {
  const q = sub(p, v.source), t = CARM.sourceToDetector / dot(q, v.normal);
  return [dot(q, v.right) * t, dot(q, v.up) * t];
}
export const detectorPoint = (v: CarmView, x: number, y: number): Vec3 => add(add(v.source, mul(v.normal, CARM.sourceToDetector)), add(mul(v.right, x), mul(v.up, y)));
