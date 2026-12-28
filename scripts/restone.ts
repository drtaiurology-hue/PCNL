/** Chạy lại phép tách sỏi trên các vùng thận đã lưu từ scan-ctc.ts: npx vite-node scripts/restone.ts <phần i/n> <thư mục> <ra.json> */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { kidneyRegion, organIndex, L, type OrganMap } from '../src/core/organs';
import { kidneyStones } from '../src/core/stones';
import type { Side, Volume } from '../src/core/types';
const [part, dir, out] = process.argv.slice(-3), [pi, pn] = part.split('/').map(Number), res: any[] = [];
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort().filter((_, i) => i % pn === pi)) {
  const tag = f.slice(0, -5), j = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')); if (!j.crops) continue;
  const lab = readFileSync(`${dir}/${tag}.lab`), m: OrganMap = { labels: new Uint8Array(lab), dims: j.organ.dims, spacing: [3, 3, 3], origin: j.organ.origin };
  for (const c of j.crops) {
    const b = gunzipSync(readFileSync(`${dir}/${tag}_${c.side}.raw.gz`)), v: Volume = { data: new Int16Array(b.buffer, b.byteOffset, b.length / 2), dims: c.dims, spacing: j.spacing, origin: c.origin, warnings: [], meta: {} as Volume['meta'] };
    const r = kidneyRegion(m, c.side as Side)!;
    for (const s of kidneyStones(v, m, {}, [c.side]).stones) {
      if (s.touchesEdge || (!s.included && s.volume < 15)) continue; let hull = 0, gut = 0, n = 0, bone = 0;
      for (const i of s.voxels) { const q = organIndex(m, [i % v.dims[0], ((i / v.dims[0]) | 0) % v.dims[1], (i / (v.dims[0] * v.dims[1])) | 0].map((w, k) => v.origin[k] + w * v.spacing[k]) as any); n++; if (q < 0) continue; if (r.hull[q]) hull++; const near = [0, 1, -1, m.dims[0], -m.dims[0], m.dims[0] * m.dims[1], -m.dims[0] * m.dims[1]].some((e) => [L.colon, L.small_bowel, L.stomach].includes(m.labels[q + e])); if (near) gut++; if ([L.lumbar, L.spine, L.ribs, L.rib12_left, L.rib12_right].includes(m.labels[q])) bone++; }
      res.push({ tag, side: c.side, id: s.id, inc: s.included, v: s.volume, d: s.maxDiameter, w: s.width, hu: s.refHU, mean: s.meanHU, c: s.centroid, hull: hull / n, gut: gut / n, bone: bone / n, gas: s.nearGas, out: s.outside });
    }
  }
}
writeFileSync(out, JSON.stringify(res));
for (const r of res) if (r.inc || (r.hull > 0.3 && r.hu > 250)) console.log(r.inc ? 'TÍNH' : 'loại', r.tag, r.side, `${r.v.toFixed(0)}mm3 ${r.d.toFixed(1)}x${r.w.toFixed(1)} ${r.hu.toFixed(0)}HU hull ${r.hull.toFixed(2)} ruột ${r.gut.toFixed(2)}`, r.gas ? 'sát ruột' : '', r.out ? 'ngoài' : '');
