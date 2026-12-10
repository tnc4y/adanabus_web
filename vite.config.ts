import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

import { handleApi } from './server/api.ts'
import { startBackground } from './server/collector.ts'
import { setupNode } from './server/node.ts'

/** Serves the local /api/* proxy from the dev server, so one `npm run dev` runs everything. */
function apiPlugin(): Plugin {
  return {
    name: 'adanabus-api',
    configureServer(server) {
      // The collector runs with the dev server (not during `vite build`).
      setupNode()
      startBackground()
      server.middlewares.use((req, res, next) => {
        handleApi(req, res).then((handled) => !handled && next(), next)
      })
    },
  }
}

export default defineConfig({
  // Relative asset paths: the same build works at a domain root and under a GitHub Pages
  // project path (/adanabus-web/). Routing is hash-based, so the page is always index.html.
  base: './',
  plugins: [react(), tailwindcss(), apiPlugin()],
  // The browser engine (src/engine/worker.ts) is a module worker.
  worker: { format: 'es' },
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  build: {
    // The map library is large and changes rarely: keep it in its own file so it stays cached.
    chunkSizeWarningLimit: 1200,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'maplibre', test: /node_modules[\\/]maplibre-gl/ },
            { name: 'vendor', test: /node_modules[\\/](react|react-dom|scheduler|@ui-sdk|@hugeicons)/ },
          ],
        },
      },
    },
  },
})
