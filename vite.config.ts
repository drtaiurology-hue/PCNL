import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const SPLIT = process.env.SPLIT === '1', PARTS = [['ai-model', 'model/organs-3mm-int8.onnx'], ['ai-wasm', 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm']], pack = (file: string) => gzipSync(readFileSync(file), { level: 9 });
/** Mô hình nhận diện cơ quan và bộ chạy WebAssembly, nén gzip. Mặc định nhúng base64 vào trang (dùng không cần mạng); SPLIT=1 thì để thành file riêng cạnh trang (dùng khi đặt trên máy chủ). */
const embedModel = (): Plugin => ({
  name: 'embed-model',
  transformIndexHtml: { order: 'post', handler: () => PARTS.map(([id, file]) => ({ tag: 'script', attrs: { id, type: 'text/plain', ...(SPLIT ? { 'data-src': `${id}.bin` } : {}) }, children: SPLIT ? '' : pack(file).toString('base64'), injectTo: 'body' as const })) },
  generateBundle() { if (SPLIT) for (const [id, file] of PARTS) this.emitFile({ type: 'asset', fileName: `${id}.bin`, source: pack(file) }); },
});
/** Bộ chạy WebAssembly đã nhúng riêng ở trên, nên không để Vite nhúng thêm bản nào vào mã. */
const noExtraWasm = (): Plugin => ({ name: 'no-extra-wasm', enforce: 'pre', transform: (code, id) => (/onnxruntime-web/.test(id) ? code.replace(/new URL\("[^"]*\.wasm",\s*import\.meta\.url\)(\.href)?/g, '"embedded.wasm"') : undefined) });
export default defineConfig({ base: './', plugins: [noExtraWasm(), viteSingleFile(), embedModel()], worker: { format: 'es', plugins: () => [noExtraWasm()] }, build: { outDir: SPLIT ? 'dist-web' : 'dist', target: 'chrome100', assetsInlineLimit: 1e8, chunkSizeWarningLimit: 90000 } });
