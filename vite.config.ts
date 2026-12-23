import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // relative URLs so the build can be hosted from any sub-path
  build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 },
  server: { host: true, port: 5173 },
});
