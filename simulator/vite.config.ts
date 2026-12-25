import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths let the built page run from any folder.
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  server: { port: 5180 },
  preview: { port: 5180 },
});
