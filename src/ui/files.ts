import { Unzip, UnzipInflate, UnzipPassThrough } from 'fflate';
import { bytesSource, parseHeader, type Slice, type Source } from '../core/dicom';

const fileSource = (f: File): Source => ({ name: f.name, size: f.size, read: async (s, e) => new Uint8Array(await f.slice(s, e).arrayBuffer()) });

async function unzip(f: File, tick: (p: number) => void): Promise<Source[]> {
  const out: Source[] = []; let err: Error | null = null;
  const u = new Unzip((e) => {
    if (e.name.endsWith('/') || /__MACOSX|\.(exe|dll|html?|jpe?g|png|pdf|txt|xml|inf)$/i.test(e.name)) return;
    const parts: Uint8Array[] = []; let n = 0;
    e.ondata = (x, d, last) => { if (x) { err = x; return; } parts.push(d.slice()); n += d.length; if (last) { const b = new Uint8Array(n); let i = 0; for (const p of parts) { b.set(p, i); i += p.length; } out.push(bytesSource(e.name, b)); } };
    e.start();
  });
  u.register(UnzipInflate); u.register(UnzipPassThrough);
  const step = 4 << 20;
  for (let p = 0; p < f.size; p += step) { u.push(new Uint8Array(await f.slice(p, p + step).arrayBuffer()), p + step >= f.size); tick(Math.min(1, (p + step) / f.size)); }
  if (err && !out.length) throw new Error('Không giải nén được file .zip này. Hãy giải nén trước rồi chọn thư mục.');
  return out;
}

/** Duyệt đệ quy các mục kéo thả. */
export async function dropped(dt: DataTransfer): Promise<File[]> {
  const roots = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  if (!roots.length) return [...dt.files];
  const out: File[] = [];
  const walk = async (e: FileSystemEntry): Promise<void> => {
    if (e.isFile) { out.push(await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no))); return; }
    const r = (e as FileSystemDirectoryEntry).createReader();
    for (;;) { const b = await new Promise<FileSystemEntry[]>((ok, no) => r.readEntries(ok, no)); if (!b.length) break; for (const x of b) await walk(x); }
  };
  for (const e of roots) await walk(e);
  return out;
}

export async function readSlices(files: File[], say: (text: string, p: number) => void): Promise<Slice[]> {
  const src: Source[] = [];
  for (const f of files) if (/\.zip$/i.test(f.name)) src.push(...(await unzip(f, (p) => say('Đang giải nén', p)))); else if (f.size > 1000 && !/^DICOMDIR$/i.test(f.name)) src.push(fileSource(f));
  const out: Slice[] = []; let next = 0, done = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { while (next < src.length) { const s = await parseHeader(src[next++]); if (s) out.push(s); if (++done % 20 === 0) say(`Đang đọc ${done}/${src.length} file`, done / src.length); } }));
  return out;
}

export async function saveFile(blob: Blob, filename: string): Promise<'saved' | 'declined'> {
  const claude = (window as any).claude;
  if (claude?.use) {
    const d = await claude.use('downloads');
    if (!d) throw new Error('Trang này không cho phép lưu file. Hãy dùng bản chạy trên máy.');
    try { await d.save({ filename, data: blob }); return 'saved'; } catch (e: any) { if (e?.code === 'declined') return 'declined'; throw new Error('Không lưu được file: ' + (e?.message ?? 'lỗi không rõ')); }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return 'saved';
}
