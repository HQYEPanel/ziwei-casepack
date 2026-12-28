import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

/** `DEMO_SITE=1 pnpm build:web` marks the public GitHub Pages demo build. */
const demoEnv =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.DEMO_SITE === '1';

export default defineConfig({
  base: './',
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString().slice(0, 10)),
    __DEMO_SITE__: JSON.stringify(demoEnv),
  },
  resolve: {
    alias: {
      '@ziwei-casepack/core': fileURLToPath(
        new URL('../../packages/core/src/index.ts', import.meta.url),
      ),
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    port: 5188,
    strictPort: false,
  },
});
