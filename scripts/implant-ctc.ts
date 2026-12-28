/** Độ nhạy của phép tìm sỏi tự động: cấy sỏi cầu vào vùng thận của nhiều người, đo lại bằng đúng hàm mà phần mềm dùng.
 *  npx vite-node scripts/implant-ctc.ts <phần i/n> <thư mục scan-ctc> <ra.json> */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { kidneyRegion, L, organIndex, type OrganMap } from '../src/core/organs';
import { kidneyStones } from '../src/core/stones';
import type { Side, Vec3, Volume } from '../src/core/types';
import { toIndex } from '../src/core/volume';
const [part, dir, out] = process.argv.slice(-3), [pi, pn] = part.split('/').map(Number), res: any[] = [], DIAM = [3, 4, 5, 6, 8, 12], HU = [400, 700, 1100];
let seed = 1; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
readdirSync(dir).filter((x) => x.endsWith('_supine.json')).sort().forEach((f, k) => {
  if (k % pn !== pi) return; const tag = f.slice(0, -5), j = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')); if (!j.crops) return;
  const m: OrganMap = { labels: new Uint8Array(readFileSync(`${dir}/${tag}.lab`)), dims: j.organ.dims, spacing: [3, 3, 3], origin: j.organ.origin };
  j.crops.forEach((c: any, q: number) => {
    seed = 1000 * k + 17 * q + 1; for (let i = 0; i < 5; i++) rnd();
    const b = gunzipSync(readFileSync(`${dir}/${tag}_${c.side}.raw.gz`)), v: Volume = { data: new Int16Array(b.buffer, b.byteOffset, b.length / 2).slice(), dims: c.dims, spacing: j.spacing, origin: c.origin, warnings: [], meta: {} as Volume['meta'] }, side = c.side as Side;
    const r = kidneyRegion(m, side)!, pool: number[] = []; r.mask.forEach((x: number, i: number) => { if (x) pool.push(i); }); const [mx, my] = m.dims, [nx, ny] = v.dims, before = kidneyStones(v, m, {}, [side]).stones.filter((s) => s.included);
    const put: { c: Vec3; d: number; hu: number; gut: boolean }[] = [];
    for (let t = 0; t < 400 && put.length < 5; t++) {
      const i = pool[Math.floor(rnd() * pool.length)], n = 6 * k + 3 * q + put.length, d = DIAM[(n + q) % 6], hu = HU[(Math.floor(n / 6) + put.length + k) % 3];
      const p = [i % mx, ((i / mx) | 0) % my, (i / (mx * my)) | 0].map((w, a) => m.origin[a] + (w + rnd() - 0.5) * 3) as Vec3; if (put.some((o) => Math.hypot(...o.c.map((w, a) => w - p[a])) < 20) || before.some((o) => Math.hypot(...o.centroid.map((w, a) => w - p[a])) < 15)) continue;
      const R = d / 2 + 0.5, at = (e: number[]) => organIndex(m, p.map((w, a) => w + R * e[a]) as Vec3); if (![[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].every((e) => { const z = at(e); return z >= 0 && r.mask[z]; })) continue;
      let gut = false; for (let e = 0; e < 60; e++) { const h = 1 - (e + 0.5) / 30, s = Math.sqrt(1 - h * h), z = organIndex(m, [p[0] + (R + 3) * s * Math.cos(e * 2.4), p[1] + (R + 3) * s * Math.sin(e * 2.4), p[2] + (R + 3) * h]); if (z >= 0 && [L.colon, L.small_bowel, L.stomach].includes(m.labels[z])) gut = true; }
      put.push({ c: p, d, hu, gut });
    }
    for (const o of put) { // trộn theo thể tích riêng phần và hàm trải điểm sigma 0,55 mm, giữ nguyên nhiễu của phim
      const i = toIndex(v, o.c).map(Math.round), R = v.spacing.map((s) => Math.ceil((o.d / 2 + 2.5) / s)), F = 0.35, cells: [number, number][] = []; let sum = 0, n = 0;
      for (let z = -R[2]; z <= R[2]; z++) for (let y = -R[1]; y <= R[1]; y++) for (let x = -R[0]; x <= R[0]; x++) {
        const g = [i[0] + x, i[1] + y, i[2] + z]; if (g.some((w, a) => w < 0 || w >= v.dims[a])) continue; const p = g.map((w, a) => v.origin[a] + w * v.spacing[a] - o.c[a]); if (Math.hypot(...p) > o.d / 2 + 2.5) continue;
        let a = 0, w = 0; for (let e = -4; e <= 4; e++) for (let f = -4; f <= 4; f++) for (let h = -4; h <= 4; h++) { const u = Math.exp(-((e * F) ** 2 + (f * F) ** 2 + (h * F) ** 2) / (2 * 0.55 ** 2)); w += u; if (Math.hypot(p[0] + e * F, p[1] + f * F, p[2] + h * F) <= o.d / 2) a += u; }
        const id = g[0] + nx * (g[1] + ny * g[2]); cells.push([id, a / w]); sum += v.data[id]; n++;
      }
      const base = sum / n; for (const [id, a] of cells) v.data[id] = Math.round(v.data[id] * (1 - a) + (o.hu + v.data[id] - base) * a);
    }
    const all = kidneyStones(v, m, {}, [side]).stones, used = new Set<unknown>();
    for (const o of put) { const s = all.filter((x) => Math.hypot(...x.centroid.map((w, a) => w - o.c[a])) < o.d / 2 + 1.5).sort((x, y) => +y.included - +x.included || y.volume - x.volume)[0]; if (s) used.add(s); res.push({ tag, side, d: o.d, hu: o.hu, gut: o.gut, hit: !!s?.included, why: s ? (s.included ? '' : s.touchesEdge ? 'biên' : s.outside ? 'ngoài' : s.nearGas ? 'sát ruột' : 'nhô ra ngoài thận') : 'không thấy', v: s?.volume, L: s?.maxDiameter, m: s?.meanHU, sd: 0 }); }
    res.push({ tag, side, plain: before.length, extra: all.filter((s) => s.included && !used.has(s)).length - before.length });
  });
  writeFileSync(out, JSON.stringify(res));
});
