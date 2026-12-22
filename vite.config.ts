import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import app from './app.config.json' with { type: 'json' };

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'app-name',
      transformIndexHtml: (html: string) => html.replaceAll('%APP_NAME%', app.appName),
    },
  ],
  define: { __APP_VERSION__: JSON.stringify(process.env.APP_VERSION ?? '1.0.0-dev') },
  build: { target: 'es2022', chunkSizeWarningLimit: 2500 },
  worker: { format: 'es' },
  test: { include: ['src/**/*.test.ts', 'tests/unit/**/*.test.ts'] },
});
