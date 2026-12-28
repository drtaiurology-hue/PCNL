import { distanceAt, spineAt, traceToSkin, type Anatomy } from './anatomy';
import { add, deg, dot, len, mul, rad, sub, unit, type Side, type Vec3, type Volume } from './types';

/**
 * Quy ước góc (bệnh nhân nằm sấp, bàn nằm ngang, phương thẳng đứng = trục sau–trước của cơ thể):
 * - axial: góc của hình chiếu kim lên mặt phẳng ngang so với phương thẳng đứng; dương khi mũi kim hướng vào đường giữa.
 * - cc: góc giữa kim và mặt phẳng ngang của cơ thể; dương khi mũi kim hướng lên đầu.
 * Khi ngắm dọc kim (bull's-eye), axial là góc xoay và cc là góc nghiêng của C-arm.
 */
export interface NeedleGeometry { axial: number; cc: number; fromVertical: number; fromTable: number; depth: number }

const medial = (side: Side) => (side === 'R' ? 1 : -1);

export function needleGeometry(entry: Vec3, target: Vec3, side: Side): NeedleGeometry {
  const d = sub(target, entry), depth = len(d), ant = -d[1], med = d[0] * medial(side);
  const fromVertical = deg(Math.acos(Math.max(-1, Math.min(1, ant / depth))));
  return { axial: deg(Math.atan2(med, ant)), cc: deg(Math.asin(d[2] / depth)), fromVertical, fromTable: 90 - fromVertical, depth };
}

/** Véc-tơ đơn vị theo chiều tiến của kim (da → đích). */
export function needleDirection(axial: number, cc: number, side: Side): Vec3 {
  const h = Math.cos(rad(cc));
  return [h * Math.sin(rad(axial)) * medial(side), -h * Math.cos(rad(axial)), Math.sin(rad(cc))];
}

export interface PathOptions {
  axialMin: number; axialMax: number; ccMax: number;
  /** Khoảng cách tối thiểu từ trục kim tới xương, phổi, khí ruột (mm). */ minBone: number; minLung: number; minGas: number; /** Tới gan, lách, túi mật, dạ dày, tụy, mạch máu lớn. */ minOrgan: number;
  maxDepth: number;
  /** Điểm trên trục đài (cổ đài hoặc bể thận), tùy chọn. */ axisPoint?: Vec3;
}
export const PATH_DEFAULTS: PathOptions = { axialMin: 15, axialMax: 70, ccMax: 40, minBone: 5, minLung: 15, minGas: 10, minOrgan: 5, maxDepth: 200 };

export type Hazard = 'bone' | 'lung' | 'gas' | 'liver' | 'spleen' | 'other';
export const HAZARDS: Hazard[] = ['bone', 'lung', 'gas', 'liver', 'spleen', 'other'];
export interface NeedlePath extends NeedleGeometry {
  entry: Vec3; target: Vec3; clearance: Record<Hazard, number>;
  /** Góc lệch so với trục đài (độ), nếu có trục. */ axisDeviation?: number;
  violations: (Hazard | 'depth')[]; cost: number;
  /** Có thể lệch hướng tối đa bao nhiêu độ mà vẫn trong giới hạn an toàn; chỉ có khi đã quét góc. */ tolerance?: number;
}
export type Reason = Hazard | 'depth' | 'outside';
export interface Suggestion { paths: NeedlePath[]; tested: number; rejected: Record<Reason, number>; map: AngleMap; /** Hướng nằm ngoài giới hạn góc nhưng rộng chỗ hơn hẳn mọi đường đề xuất. */ wider: NeedlePath | null }

/** Dựng một đường kim tới `target` theo góc cho trước và đo khoảng cách an toàn. Null nếu không tìm được da trong trường chụp. */
export function evaluatePath(vol: Volume, a: Anatomy, target: Vec3, axial: number, cc: number, side: Side, options: Partial<PathOptions> = {}): NeedlePath | null {
  const o = { ...PATH_DEFAULTS, ...options }, dir = needleDirection(axial, cc, side), out = mul(dir, -1);
  const hit = traceToSkin(vol, a, target, out);
  if (!hit) return null;
  const c = { bone: 1e6, lung: 1e6, gas: 1e6, liver: 1e6, spleen: 1e6, other: 1e6 }, maps: [Hazard, Float32Array | null][] = [['bone', a.dBone], ['lung', a.dLung], ['gas', a.dGas], ['liver', a.dLiver], ['spleen', a.dSpleen], ['other', a.dOther]];
  for (let t = 0; t <= hit.depth; t += 1) {
    const p = add(target, mul(out, t));
    for (const [k, m] of maps) if (m) { const d = distanceAt(a, m, p); if (d < c[k]) c[k] = d; }
  }
  const violations: NeedlePath['violations'] = [];
  if (c.bone < o.minBone) violations.push('bone'); if (c.lung < o.minLung) violations.push('lung');
  if (c.gas < o.minGas) violations.push('gas'); for (const k of ['liver', 'spleen', 'other'] as const) if (c[k] < o.minOrgan) violations.push(k);
  if (hit.depth > o.maxDepth) violations.push('depth');
  const axisDeviation = o.axisPoint && len(sub(o.axisPoint, target)) > 1 ? deg(Math.acos(Math.max(-1, Math.min(1, dot(dir, unit(sub(o.axisPoint, target))))))) : undefined;
  // Điểm phạt: 1 điểm mỗi cm độ sâu; 1 điểm mỗi 10° lệch trục đài (hoặc lệch hướng 30° sau bên nếu chưa có trục); thêm khi sát giới hạn an toàn.
  const tight = (v: number, m: number) => Math.max(0, 1 - (v - m) / 10);
  const aim = axisDeviation ?? deg(Math.acos(Math.min(1, dot(dir, needleDirection(30, 0, side)))));
  const cost = hit.depth / 10 + aim / 10 + tight(c.bone, o.minBone) + 2 * tight(c.lung, o.minLung) + 2 * tight(c.gas, o.minGas) + tight(Math.min(c.liver, c.spleen, c.other), o.minOrgan);
  return { ...needleGeometry(hit.point, target, side), entry: hit.point, target, clearance: c, axisDeviation, violations, cost };
}

/** Bản đồ góc: mỗi ô là một hướng kim tới cùng một đích. */
export interface AngleMap { axial: number[]; cc: number[]; cells: { path: NeedlePath | null; ok: boolean; reason: Reason | null; tolerance: number }[] }
export const MAP_RANGE = { axial: [-10, 95], cc: [-50, 50], step: 2.5 };

const between = (a: Vec3, b: Vec3) => deg(Math.acos(Math.max(-1, Math.min(1, dot(a, b)))));

/** Quét mọi hướng trong MAP_RANGE. Dung sai của một hướng = góc tới hướng bị loại gần nhất. */
export function scanAngles(vol: Volume, a: Anatomy, target: Vec3, side: Side, options: Partial<PathOptions> = {}): AngleMap {
  const list = ([x, y]: number[]) => Array.from({ length: Math.round((y - x) / MAP_RANGE.step) + 1 }, (_, i) => x + i * MAP_RANGE.step), axial = list(MAP_RANGE.axial), cc = list(MAP_RANGE.cc);
  const cells: AngleMap['cells'] = [], dir: Vec3[] = [], bad: Vec3[] = [];
  for (const c of cc) for (const x of axial) {
    const path = evaluatePath(vol, a, target, x, c, side, options), ok = !!path && !path.violations.length, d = needleDirection(x, c, side);
    cells.push({ path, ok, reason: !path ? 'outside' : path.violations[0] ?? null, tolerance: 0 }); dir.push(d); if (!ok) bad.push(d);
  }
  cells.forEach((c, i) => {
    if (!c.ok) return; let m = -1; for (const b of bad) { const k = dot(dir[i], b); if (k > m) m = k; }
    // Ngoài phạm vi đã quét thì coi như chưa biết là an toàn.
    const x = axial[i % axial.length], y = cc[(i / axial.length) | 0], rim = Math.min(MAP_RANGE.cc[1] - Math.abs(y), Math.min(x - MAP_RANGE.axial[0], MAP_RANGE.axial[1] - x) * Math.cos(rad(y)));
    c.tolerance = Math.max(0, Math.min(rim, bad.length ? deg(Math.acos(Math.min(1, m))) - MAP_RANGE.step / 2 : Infinity)); c.path!.tolerance = c.tolerance;
    c.path!.cost += 2 * Math.max(0, 1 - c.tolerance / 10); // ưu tiên hướng còn dư địa khi tay lệch
  });
  return { axial, cc, cells };
}

/** Hướng ngoài giới hạn phải có dung sai lớn hơn chừng này độ thì mới đáng nhắc. */
const WIDER = 3;
/** Chọn tối đa `max` đường khác nhau rõ rệt trong giới hạn góc, từ bản đồ góc. */
export function suggestPaths(vol: Volume, a: Anatomy, target: Vec3, side: Side, options: Partial<PathOptions> = {}, max = 5): Suggestion {
  const o = { ...PATH_DEFAULTS, ...options }, map = scanAngles(vol, a, target, side, o), rejected: Suggestion['rejected'] = { bone: 0, lung: 0, gas: 0, liver: 0, spleen: 0, other: 0, depth: 0, outside: 0 }, ok: NeedlePath[] = [];
  let tested = 0, wider: NeedlePath | null = null;
  map.cells.forEach((c, i) => {
    const x = map.axial[i % map.axial.length], y = map.cc[(i / map.axial.length) | 0];
    if (x < o.axialMin - 1e-6 || x > o.axialMax + 1e-6 || Math.abs(y) > o.ccMax + 1e-6) { if (c.ok && c.tolerance > (wider?.tolerance ?? 0)) wider = c.path; return; }
    tested++; if (c.ok) ok.push(c.path!); else if (!c.path) rejected.outside++; else for (const v of c.path.violations) rejected[v]++;
  });
  ok.sort((x, y) => x.cost - y.cost);
  const paths: NeedlePath[] = [];
  for (const p of ok) { if (paths.length >= max) break; if (paths.every((q) => between(needleDirection(p.axial, p.cc, side), needleDirection(q.axial, q.cc, side)) >= 12)) paths.push(p); }
  const best = paths.reduce((t, p) => Math.max(t, p.tolerance ?? 0), 0);
  return { paths, tested, rejected, map, wider: wider && (wider as NeedlePath).tolerance! >= best + WIDER ? wider : null };
}

export interface Landmarks { midlineX?: number; rib12?: Vec3; crest?: Vec3 }
export interface SkinPosition {
  midlineX: number; /** Khoảng cách ngang (thước thẳng) và theo mặt da (thước dây) tới đường mỏm gai, mm. */ lateral: number; arc: number | null;
  /** Dương = điểm vào nằm phía đầu so với mốc. */ rib12?: { cranial: number; lateral: number }; crest?: { cranial: number; lateral: number };
}

export function skinPosition(vol: Volume, a: Anatomy, entry: Vec3, side: Side, marks: Landmarks = {}): SkinPosition | null {
  const midlineX = marks.midlineX ?? spineAt(a, entry[2]);
  if (!Number.isFinite(midlineX)) return null;
  const s = -medial(side), lateral = (entry[0] - midlineX) * s;
  // Cung da: quét tia từ một điểm trong thân nằm trên đường giữa.
  const g = a.grid, k = Math.max(0, Math.min(g.dims[2] - 1, Math.round((entry[2] - g.origin[2]) / g.spacing[2])));
  let sy = 0, n = 0; for (let i = 0; i < g.dims[0] * g.dims[1]; i++) if (a.body[k * g.dims[0] * g.dims[1] + i]) { sy += (i / g.dims[0]) | 0; n++; }
  let arc: number | null = null;
  if (n && lateral > 0) {
    const c: Vec3 = [midlineX, g.origin[1] + (sy / n) * g.spacing[1], entry[2]], end = Math.atan2(lateral, entry[1] - c[1]), steps = Math.max(1, Math.ceil(end / rad(2)));
    let prev: Vec3 | null = null; arc = 0;
    for (let i = 0; i <= steps && arc !== null; i++) {
      const t = (end * i) / steps, h = i === steps ? { point: entry } : traceToSkin(vol, a, c, [s * Math.sin(t), Math.cos(t), 0]);
      if (!h) arc = null; else { if (prev) arc += len(sub(h.point, prev)); prev = h.point; }
    }
  }
  const rel = (m?: Vec3) => m && { cranial: entry[2] - m[2], lateral: (entry[0] - m[0]) * s };
  return { midlineX, lateral, arc, rib12: rel(marks.rib12), crest: rel(marks.crest) };
}

/** Dịch chuyển thận khi chuyển từ nằm ngửa sang nằm sấp, mm. */
export interface Shift { cranial: number; ventral: number; medial: number }
/** Trung bình, chỉ gồm thành phần có ý nghĩa thống kê (Deshmukh 2022, doi:10.1089/end.2021.0217). */
export const SHIFT_DEFAULTS: Record<Side, Shift> = { R: { cranial: 16.8, ventral: 0, medial: 0 }, L: { cranial: 0, ventral: 7.5, medial: 0 } };
/**
 * Trung bình tự đo trên các cặp phim ngửa và sấp của cùng người (CT COLONOGRAPHY, doi:10.7937/K9/TCIA.2015.NWTESAY1), so với đốt sống ngang mức thận.
 * Ghép hình tự động (scripts/pairs.ts), người không có bệnh thận chọn trước, ruột được bơm khí. Chi tiết: docs/VALIDATION.md.
 */
export const SHIFT_CTC: Record<Side, Shift> = { R: { cranial: 24, ventral: 0, medial: 8 }, L: { cranial: -1, ventral: 14, medial: 8 } };
/** Sai lệch của kế hoạch lập trên phim ngửa khi đối chiếu với phim sấp của cùng người. */
export const SUPINE_ERROR = { people: 98, kidneys: 165, medianMiss: 28, p90Miss: 54 };

export interface ShiftResult { target: Vec3; geometry: NeedleGeometry; /** Mũi kim cách đài bao xa nếu giữ nguyên góc cũ, mm. */ miss: number }
/** Cùng điểm vào da, đài dịch theo `s`: góc và độ sâu mới, và độ trượt đích nếu không chỉnh. */
export function shiftScenario(entry: Vec3, target: Vec3, side: Side, s: Shift): ShiftResult {
  const t = add(target, [s.medial * medial(side), -s.ventral, s.cranial]), dir = unit(sub(target, entry)), v = sub(t, entry);
  return { target: t, geometry: needleGeometry(entry, t, side), miss: len(sub(v, mul(dir, dot(v, dir)))) };
}
