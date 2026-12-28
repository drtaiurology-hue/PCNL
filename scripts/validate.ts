/** Kiểm định trên CT thật có cấy sỏi số: npx vite-node scripts/validate.ts <thư mục DICOM> <truth.json> */
import { readFileSync } from 'node:fs';
import { buildAnatomy } from '../src/core/anatomy';
import { skinPosition, suggestPaths } from '../src/core/path';
import { segmentStones } from '../src/core/stones';
import type { Vec3 } from '../src/core/types';
import { loadDir } from './node-load';
const [dir, truthFile] = process.argv.slice(-2);
const t: number[] = JSON.parse(readFileSync(truthFile, 'utf8')), v = await loadDir(dir);
for (const [name, box] of [['thận trái', { min: [58, -195, -578] as Vec3, max: [106, -138, -487] as Vec3 }], ['thận phải, không có sỏi', { min: [-80, -175, -545] as Vec3, max: [-20, -112, -430] as Vec3 }]] as const) {
  const s = segmentStones(v, box); console.log(name, s.length, 'cấu trúc'); console.log(s.slice(0, 25).map((x) => `${x.id} ${x.volume.toFixed(0)}mm3 D${x.maxDiameter.toFixed(1)} HU${x.meanHU.toFixed(0)} @${x.centroid.map((c) => c.toFixed(0))}${x.touchesEdge ? ' (chạm biên)' : ''}`));
  if (name === 'thận trái') {
    const inc = s.filter((x) => x.included); inc.slice(0, 3).forEach((x, i) => console.log(`  viên ${i + 1}: đo ${x.volume.toFixed(0)}, thật ${t[i].toFixed(0)} mm3, sai ${((x.volume / t[i] - 1) * 100).toFixed(1)} %`));
    const T: Vec3 = [88, -160, -562], a = buildAnatomy(v, inc.map((x) => x.voxels), T), r = suggestPaths(v, a, T, 'L', { axisPoint: [84, -169, -548] });
    console.log('hướng thử', r.tested, 'loại', r.rejected); for (const p of r.paths) { const k = skinPosition(v, a, p.entry, 'L')!; console.log(`  ngang ${p.axial.toFixed(0)} đầu-chân ${p.cc.toFixed(0)} sâu ${p.depth.toFixed(0)} xương ${p.clearance.bone.toFixed(0)} khí ${p.clearance.gas.toFixed(0)} phổi ${p.clearance.lung.toFixed(0)} mỏm gai ${k.lateral.toFixed(0)}/${k.arc?.toFixed(0)} da ${p.entry.map((c) => c.toFixed(0))}`); }
  }
}
