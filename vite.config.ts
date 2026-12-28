import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
export default defineConfig({ base: './', plugins: [viteSingleFile()], build: { target: 'chrome100', assetsInlineLimit: 1e8, chunkSizeWarningLimit: 9000 } });
