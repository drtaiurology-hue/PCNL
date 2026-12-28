import type { Infer } from '../core/organs';
import Worker from './organ.worker?worker&inline';

/** Mô hình và bộ chạy được nén gzip: nhúng thẳng vào trang, hoặc nằm thành file cạnh trang khi đặt trên máy chủ. */
async function asset(id: string): Promise<Uint8Array> {
  const e = document.getElementById(id), src = e?.dataset.src; let u: Uint8Array<ArrayBuffer>;
  if (src) { const r = await fetch(src); if (!r.ok) throw new Error(`Không tải được ${src}.`); u = new Uint8Array(await r.arrayBuffer()); }
  else { if (!e?.textContent) throw new Error('Bản này không kèm mô hình nhận diện cơ quan.'); const t = atob(e.textContent.trim()); u = new Uint8Array(t.length); for (let i = 0; i < u.length; i++) u[i] = t.charCodeAt(i); }
  if (u[0] !== 0x1f || u[1] !== 0x8b) return u; // máy chủ đã tự giải nén
  return new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
export const hasModel = () => { const e = document.getElementById('ai-model'); return !!(e?.dataset.src || e?.textContent); };

let ready: Promise<Infer> | null = null;
export function loadInfer(): Promise<Infer> { return (ready ??= boot().catch((e) => { ready = null; throw e; })); }
async function boot(): Promise<Infer> {
  const [model, wasm] = await Promise.all([asset('ai-model'), asset('ai-wasm')]);
  try {
    const w = new Worker(), ask = (m: any, t: Transferable[] = []) => new Promise<any>((ok, no) => { w.onmessage = (e: MessageEvent) => (e.data.error ? no(new Error(e.data.error)) : ok(e.data)); w.onerror = (e: ErrorEvent) => no(new Error(e.message || 'Trình duyệt chặn luồng xử lý nền.')); w.postMessage(m, t); });
    await ask({ model, wasm });
    let chain: Promise<any> = Promise.resolve();
    return (image, size) => { const r = chain.then(() => ask({ image, size }, [image.buffer])).then((m) => m.out as Uint8Array); chain = r.catch(() => {}); return r; };
  } catch { // không tạo được luồng nền: chạy ngay trên trang
    const { createInfer } = await import('../core/infer'); return createInfer(model, wasm);
  }
}
