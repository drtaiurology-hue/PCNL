import type { Volume } from '../src/core/types';
/** Bộ ghi DICOM tối thiểu (Explicit VR LE) cho kiểm thử. */
export interface WriteOpts { position?: string; seriesUid?: string; acquisition?: number; iop?: number[]; contrast?: string; ts?: string; encode?: (raw: Int16Array, rows: number, cols: number) => Uint8Array; offset?: number }
function el(g: number, e: number, vr: string, v: string | number[] | Uint8Array): Uint8Array {
  let b: Uint8Array;
  if (typeof v === 'string') { b = new TextEncoder().encode(v); if (b.length % 2) b = Uint8Array.from([...b, vr === 'UI' ? 0 : 32]); }
  else if (v instanceof Uint8Array) b = v; else b = new Uint8Array(Uint16Array.from(v).buffer);
  const long = vr === 'OW' || vr === 'OB', h = new DataView(new ArrayBuffer(long ? 12 : 8));
  h.setUint16(0, g, true); h.setUint16(2, e, true); h.setUint8(4, vr.charCodeAt(0)); h.setUint8(5, vr.charCodeAt(1));
  if (long) h.setUint32(8, b.length, true); else h.setUint16(6, b.length, true);
  const o = new Uint8Array(h.byteLength + b.length); o.set(new Uint8Array(h.buffer)); o.set(b, h.byteLength); return o;
}
const cat = (p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((a, b) => a + b.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
function encapsulated(b: Uint8Array): Uint8Array {
  if (b.length % 2) b = Uint8Array.from([...b, 0]);
  const w = (g: number, e: number, l: number) => { const h = new DataView(new ArrayBuffer(8)); h.setUint16(0, g, true); h.setUint16(2, e, true); h.setUint32(4, l, true); return new Uint8Array(h.buffer); };
  const head = new Uint8Array([0xe0, 0x7f, 0x10, 0, 0x4f, 0x42, 0, 0, 255, 255, 255, 255]);
  return cat([head, w(0xfffe, 0xe000, 0), w(0xfffe, 0xe000, b.length), b, w(0xfffe, 0xe0dd, 0)]);
}
export function writeDicom(v: Volume, o: WriteOpts = {}): Uint8Array[] {
  const prone = /P$/.test(o.position ?? 'HFS'), feet = /^FF/.test(o.position ?? ''), fy = prone, fx = prone !== feet, [nx, ny, nz] = v.dims, ts = o.ts ?? '1.2.840.10008.1.2.1', files: Uint8Array[] = [];
  const iop = o.iop ?? [fx ? -1 : 1, 0, 0, 0, fy ? -1 : 1, 0];
  for (let z = 0; z < nz; z++) {
    const raw = new Int16Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) raw[j * nx + i] = v.data[z * nx * ny + ((fy ? ny - 1 - j : j) * nx + (fx ? nx - 1 - i : i))] + (o.offset ?? 0);
    const ipp = [fx ? v.origin[0] + (nx - 1) * v.spacing[0] : v.origin[0], fy ? v.origin[1] + (ny - 1) * v.spacing[1] : v.origin[1], v.origin[2] + z * v.spacing[2]];
    const px = o.encode ? encapsulated(o.encode(raw, ny, nx)) : el(0x7fe0, 0x10, 'OW', new Uint8Array(raw.buffer));
    files.push(cat([new Uint8Array(128), new TextEncoder().encode('DICM'),
      ...(() => { const t = el(2, 0x10, 'UI', ts); return [el(2, 0, 'UL', [t.length, 0]), t]; })(),
      el(8, 8, 'CS', 'ORIGINAL\\PRIMARY\\AXIAL'), el(8, 0x60, 'CS', 'CT'), el(8, 0x103e, 'LO', 'BUNG KHONG CAN QUANG'),
      el(0x10, 0x10, 'PN', 'NGUYEN^VAN A'), el(0x10, 0x20, 'LO', 'BN001'),
      ...(o.contrast ? [el(0x18, 0x10, 'LO', o.contrast)] : []),
      el(0x18, 0x50, 'DS', String(v.spacing[2])), el(0x18, 0x5100, 'CS', o.position ?? 'HFS'), el(0x20, 0xe, 'UI', o.seriesUid ?? '1.2.3'),
      el(0x20, 0x12, 'IS', String(o.acquisition ?? 1)), el(0x20, 0x13, 'IS', String(z + 1 + ((o.acquisition ?? 1) - 1) * nz)),
      el(0x20, 0x32, 'DS', ipp.map((n) => n.toFixed(4)).join('\\')), el(0x20, 0x37, 'DS', iop.join('\\')),
      el(0x28, 2, 'US', [1]), el(0x28, 0x10, 'US', [ny]), el(0x28, 0x11, 'US', [nx]), el(0x28, 0x30, 'DS', `${v.spacing[1]}\\${v.spacing[0]}`),
      el(0x28, 0x100, 'US', [16]), el(0x28, 0x101, 'US', [16]), el(0x28, 0x102, 'US', [15]), el(0x28, 0x103, 'US', [1]),
      el(0x28, 0x1052, 'DS', String(-(o.offset ?? 0))), el(0x28, 0x1053, 'DS', '1'), px]));
  }
  return files;
}
