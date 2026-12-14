// Builds the engine for the mobile app as one plain script: mobile/assets/engine/engine.js.
// Run with `npm run engine`; the app loads it into a hidden WebView (src/engine/embed.ts).

import path from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  build: {
    outDir: 'mobile/assets/engine',
    emptyOutDir: true,
    copyPublicDir: false,
    target: 'es2022',
    lib: {
      entry: 'src/engine/embed.ts',
      formats: ['iife'],
      name: 'adanabusEngine',
      fileName: () => 'engine.js',
    },
  },
})
