import * as ort from 'onnxruntime-web/wasm';
import type { Infer } from './organs';

/** Nạp mô hình ONNX, chạy trên CPU bằng WebAssembly một luồng (không cần card đồ họa, không cần mạng). */
export async function createInfer(model: Uint8Array, wasm: Uint8Array): Promise<Infer> {
  ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = wasm; ort.env.logLevel = 'error';
  const s = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  return async (image, n) => { const r = await s.run({ image: new ort.Tensor('float32', image, [1, 1, n, n, n]) }); return r.labels.data as Uint8Array; };
}
