import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // The spelling dictionary is a big chunk, loaded only when first used
    chunkSizeWarningLimit: 1500,
  },
})
