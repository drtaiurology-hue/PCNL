import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildVolume, bytesSource, groupSeries, parseHeader, type Slice } from '../src/core/dicom';
/** Nạp một thư mục DICOM trong Node (dùng cho kiểm định). */
export async function loadDir(dir: string) {
  const files = readdirSync(dir).map((f) => bytesSource(f, readFileSync(join(dir, f))));
  const s = groupSeries((await Promise.all(files.map(parseHeader))).filter((x): x is Slice => !!x));
  return buildVolume(s[0]);
}
