import type { Mesh } from '../core/mesh';
import type { Stone } from '../core/stones';
import type { Vec3 } from '../core/types';

/** Bảng sỏi dạng CSV (dấu phẩy thập phân kiểu Việt Nam, phân cột bằng dấu chấm phẩy, có BOM để Excel đọc đúng). */
export function stonesCsv(stones: Stone[]): Blob {
  const n = (v: number, d = 1) => v.toFixed(d).replace('.', ','), side = (s: Stone) => (s.side === 'R' ? 'phải' : s.side === 'L' ? 'trái' : '');
  const rows = [['Viên', 'Thận', 'Tính là sỏi', 'Thể tích (mm³)', 'Dài (mm)', 'Rộng (mm)', 'HU trung bình', 'Ngưỡng biên (HU)', 'x trái (mm)', 'y sau (mm)', 'z đầu (mm)'], ...stones.map((s) => [s.id, side(s), s.included ? 'có' : 'không', n(s.volume), n(s.maxDiameter), n(s.width), n(s.meanHU, 0), n(s.threshold, 0), ...s.centroid.map((c) => n(c))])];
  return new Blob(['\ufeff' + rows.map((r) => r.join(';')).join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
}

/** Mô hình 3D dạng STL nhị phân, đơn vị mm, hệ LPS; pháp tuyến hướng ra ngoài. */
export function meshesStl(meshes: Mesh[]): Blob {
  const n = meshes.reduce((a, m) => a + m.indices.length / 3, 0), v = new DataView(new ArrayBuffer(84 + 50 * n)); v.setUint32(80, n, true); let o = 84;
  for (const m of meshes) for (let i = 0; i < m.indices.length; i += 3) {
    const p = [0, 1, 2].map((k) => { const j = 3 * m.indices[i + k]; return [m.positions[j], m.positions[j + 1], m.positions[j + 2]] as Vec3; }), a = p[1].map((x, k) => x - p[0][k]), b = p[2].map((x, k) => x - p[0][k]);
    const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...c) || 1; for (const q of [c.map((x) => x / l), ...p]) for (const x of q) { v.setFloat32(o, x, true); o += 4; } o += 2;
  }
  return new Blob([v.buffer], { type: 'model/stl' });
}

/** Kế hoạch lưu lại để mở tiếp. Không chứa họ tên; khớp với phim bằng mã series. */
export interface PlanFile {
  app: 'pcnl-planner'; version: 1; series: string; side: 'R' | 'L'; supine: boolean; marks: Record<string, Vec3>; needle: { axial: number; cc: number } | null; limits: Record<string, string>;
  posture: { roll: number; pitch: number }; shift: { cranial: number; ventral: number; medial: number }; box: { min: Vec3; max: Vec3 } | null; excluded: Vec3[]; added: Vec3[]; note: string; score: { obstruction: string; calyces: string };
}
export function parsePlan(text: string, series: string): PlanFile {
  let p: any; try { p = JSON.parse(text); } catch { throw new Error('File kế hoạch không đọc được.'); }
  const v3 = (x: any) => Array.isArray(x) && x.length === 3 && x.every((n) => Number.isFinite(n)), num = (x: any) => (Number.isFinite(x) ? x : 0);
  if (p?.app !== 'pcnl-planner' || p.version !== 1) throw new Error('Đây không phải file kế hoạch của phần mềm này.');
  if (p.series !== series) throw new Error('File kế hoạch này thuộc về phim khác. Hãy mở đúng series rồi thử lại.');
  const list = (x: any): Vec3[] => (Array.isArray(x) ? x.filter(v3) : []);
  return {
    app: 'pcnl-planner', version: 1, series, side: p.side === 'L' ? 'L' : 'R', supine: p.supine !== false, marks: Object.fromEntries(Object.entries(p.marks ?? {}).filter(([, x]) => v3(x))) as Record<string, Vec3>,
    needle: Number.isFinite(p.needle?.axial) && Number.isFinite(p.needle?.cc) ? { axial: p.needle.axial, cc: p.needle.cc } : null, limits: Object.fromEntries(Object.entries(p.limits ?? {}).filter(([, x]) => typeof x === 'string' && Number.isFinite(parseFloat(x as string)))) as Record<string, string>,
    posture: { roll: num(p.posture?.roll), pitch: num(p.posture?.pitch) }, shift: { cranial: num(p.shift?.cranial), ventral: num(p.shift?.ventral), medial: num(p.shift?.medial) }, box: p.box && v3(p.box.min) && v3(p.box.max) ? { min: p.box.min, max: p.box.max } : null,
    excluded: list(p.excluded), added: list(p.added), note: typeof p.note === 'string' ? p.note.slice(0, 5000) : '', score: { obstruction: p.score?.obstruction === 'severe' ? 'severe' : 'mild', calyces: ['3', 'staghorn'].includes(p.score?.calyces) ? p.score.calyces : '1-2' },
  };
}
