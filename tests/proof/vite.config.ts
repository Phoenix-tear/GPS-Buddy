import { defineConfig } from 'vite';

export default defineConfig({ root: 'tests/proof', base: './', worker: { format: 'es' }, build: { outDir: '../output/proof', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 2500 } });
