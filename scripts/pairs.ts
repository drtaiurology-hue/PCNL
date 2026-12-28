/** Kế hoạch lập trên phim ngửa so với giải phẫu thật trên phim sấp của cùng người.
 *  npx vite-node scripts/pairs.ts <phần i/n> <thư mục scan-ctc> <reg_pairs.json> <ra.json> */
import { readFileSync, writeFileSync } from 'node:fs';
import { buildAnatomy, spineAt } from '../src/core/anatomy';
import { tableAngles } from '../src/core/carm';
import { findLandmarks, kidneyRegion, L, sinusCentre, type OrganMap } from '../src/core/organs';
import { needleDirection, needleGeometry, suggestPaths } from '../src/core/path';
import { add, deg, len, mul, sub, dot, type Side, type Vec3, type Volume } from '../src/core/types';
import { sample } from '../src/core/volume';
const [part, dir, regf, out] = process.argv.slice(-4), [pi, pn] = part.split('/').map(Number), reg = JSON.parse(readFileSync(regf, 'utf8')), res: any[] = [];
const load = (t: string) => { const j = JSON.parse(readFileSync(`${dir}/${t}.json`, 'utf8')), b = readFileSync(`${dir}/${t}.vol`), v: Volume = { data: new Int16Array(new Uint8Array(b).buffer), dims: j.grid.dims, spacing: j.grid.spacing, origin: j.grid.origin, warnings: [], meta: { patientPosition: j.pos } as Volume['meta'] }, m: OrganMap = { labels: new Uint8Array(readFileSync(`${dir}/${t}.lab`)), dims: j.organ.dims, spacing: [3, 3, 3], origin: j.organ.origin }; return { v, m }; };
const T = (R: number[][], t: number[], p: Vec3): Vec3 => R.map((r, k) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + t[k]) as Vec3;
for (const id of Object.keys(reg).filter((_, i) => i % pn === pi)) {
  if (!Object.keys(reg[id]).length) continue; writeFileSync(out, JSON.stringify(res)); const t0 = Date.now(), s = load(`${id}_supine`), q = load(`${id}_prone`), ap = buildAnatomy(q.v, [], undefined, q.m), fs = findLandmarks(s.m), fp = findLandmarks(q.m);
  for (const side of Object.keys(reg[id]) as Side[]) {
    const r = reg[id][side], k = kidneyRegion(s.m, side)!, lab = side === 'R' ? L.kidney_right : L.kidney_left, [nx, ny] = s.m.dims, o = side === 'R' ? -1 : 1;
    // Đích: tâm phần xoang ở một phần ba dưới của thận, ước lượng nhóm đài dưới.
    let lo = Infinity, hi = -Infinity; const zs: number[] = []; for (let i = 0; i < k.hull.length; i++) if (s.m.labels[i] === lab) { const z = (i / (nx * ny)) | 0; if (z < lo) lo = z; if (z > hi) hi = z; zs.push(z); }
    const c = [0, 0, 0], ck = [0, 0, 0]; let n = 0, nk = 0; for (let i = 0; i < k.hull.length; i++) { const p = [i % nx, ((i / nx) | 0) % ny, (i / (nx * ny)) | 0], f = (p[2] - lo) / (hi - lo); if (s.m.labels[i] === lab) { nk++; p.forEach((w, a) => (ck[a] += w)); } if (k.hull[i] && f > 0.2 && f < 0.42 && (s.m.labels[i] !== lab)) { n++; p.forEach((w, a) => (c[a] += w)); } }
    if (n < 15) { continue; } const w = (a: number[], m: number) => a.map((x, j) => s.m.origin[j] + (x / m) * 3) as Vec3, target = w(c, n), centre = w(ck, nk);
    const a = buildAnatomy(s.v, [], target, s.m), plan = suggestPaths(s.v, a, target, side, { axisPoint: sinusCentre(s.m, side, target) ?? undefined }).paths[0]; if (!plan) { res.push({ id, side, none: true }); continue; }
    const mid = (f: typeof fs, an: typeof a, z: number) => f.midline?.(z) ?? spineAt(an, z), lateral = Math.abs(plan.entry[0] - mid(fs, a, plan.entry[2]));
    const e1 = T(r.Rs, r.ts, plan.entry), x = mid(fp, ap, e1[2]) + o * lateral, hiY = q.v.origin[1] + (q.v.dims[1] - 1) * q.v.spacing[1]; let y = hiY; while (y > hiY - 260 && sample(q.v, x, y, e1[2]) < -350) y -= 0.5; if (y <= hiY - 259 || y > hiY - 3) { res.push({ id, side, cut: true }); continue; }
    const entry: Vec3 = [x, y, e1[2]], t2 = T(r.Rk, r.tk, target), g = needleGeometry(entry, t2, side), up = T(r.Rs, [0, 0, 0], [0, 1, 0]), roll = deg(-Math.asin(up[0] * o)), pitch = deg(Math.atan2(-up[2], up[1]));
    const d = sub(T(r.Rk, r.tk, centre), T(r.Rs, r.ts, centre)), tab = tableAngles(plan.axial, plan.cc, side, { roll, pitch });
    const miss = (ax: number, cc: number, depth: number) => { const u = needleDirection(ax, cc, side), tip = add(entry, mul(u, depth)), h = sub(t2, entry); return { tip: len(sub(tip, t2)), line: len(sub(h, mul(u, dot(h, u)))) }; };
    res.push({ id, side, plan: { axial: plan.axial, cc: plan.cc, depth: plan.depth, lateral }, real: { axial: g.axial, cc: g.cc, depth: g.depth }, posture: { roll, pitch }, corrected: { axial: tab.axial, cc: tab.cc }, shift: { cranial: d[2], ventral: -d[1], medial: -d[0] * o }, raw: miss(plan.axial, plan.cc, plan.depth), fix: miss(tab.axial, tab.cc, plan.depth) });
  }
  console.log(id, Date.now() - t0, 'ms');
}
writeFileSync(out, JSON.stringify(res));
