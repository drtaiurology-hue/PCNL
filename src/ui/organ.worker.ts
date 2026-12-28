import { createInfer } from '../core/infer';
import type { Infer } from '../core/organs';
let infer: Infer | null = null;
const post = (m: any, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
self.onmessage = async (e: MessageEvent) => {
  const m = e.data;
  try {
    if (m.model) { infer = await createInfer(m.model, m.wasm); post({ ready: true }); }
    else { const out = (await infer!(m.image, m.size)).slice(); post({ out }, [out.buffer]); }
  } catch (x) { post({ error: String((x as Error)?.message ?? x) }); }
};
