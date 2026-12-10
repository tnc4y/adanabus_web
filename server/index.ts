// Production server: serves the built app (dist/) and the /api/* proxy.
// Run with: npm run build && npm start   (Node 22.18+ runs this TypeScript directly)

import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'

import { handleApi } from './api.ts'
import { startBackground, stopBackground } from './collector.ts'

if (existsSync('.env')) process.loadEnvFile('.env')
startBackground()
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    // Write what was collected before leaving.
    stopBackground()
    process.exit(0)
  })
}

const DIST = path.resolve(process.cwd(), 'dist')
const PORT = Number(process.env.PORT ?? 8787)
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
}

createServer(async (req, res) => {
  if (await handleApi(req, res)) return
  const url = new URL(req.url ?? '/', 'http://local')
  let file = path.join(DIST, decodeURIComponent(url.pathname))
  if (file !== DIST && !file.startsWith(DIST + path.sep)) {
    res.writeHead(403).end()
    return
  }
  if (!existsSync(file) || statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
  const ext = path.extname(file)
  res.writeHead(200, {
    'Content-Type': TYPES[ext] ?? 'application/octet-stream',
    'Cache-Control': file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  createReadStream(file).pipe(res)
}).listen(PORT, () => {
  console.log(`AdanaBus web: http://localhost:${PORT}`)
})
