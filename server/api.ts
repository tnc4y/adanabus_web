// The /api/* endpoints over HTTP, for the Vite dev server (vite.config.ts) and the
// production server (server/index.ts). The answers come from routes.ts; this adds CORS,
// gzip and the optional TomTom traffic tiles (they need a key, so only a server has them).

import type { IncomingMessage, ServerResponse } from 'node:http'
import { gzipSync } from 'node:zlib'

import { answer } from './routes.ts'

// ── Optional: TomTom traffic tiles (only with TOMTOM_KEY) ────────────────────

const tileCache = new Map<string, { at: number; body: Buffer }>()

async function trafficTile(z: number, x: number, y: number, dark: boolean): Promise<Buffer | null> {
  const key = process.env.TOMTOM_KEY?.trim()
  if (!key) return null
  const id = `${dark ? 'd' : 'l'}/${z}/${x}/${y}`
  const hit = tileCache.get(id)
  if (hit && Date.now() - hit.at < 120_000) return hit.body
  const style = dark ? 'relative0-dark' : 'relative0'
  const res = await fetch(`https://api.tomtom.com/traffic/map/4/tile/flow/${style}/${z}/${x}/${y}.png?key=${encodeURIComponent(key)}&tileSize=256`)
  if (!res.ok) throw new Error(`TomTom ${res.status}`)
  const body = Buffer.from(await res.arrayBuffer())
  if (tileCache.size > 800) tileCache.delete(tileCache.keys().next().value!)
  tileCache.set(id, { at: Date.now(), body })
  return body
}

// ── HTTP ─────────────────────────────────────────────────────────────────────

function send(req: IncomingMessage, res: ServerResponse, status: number, body: unknown, maxAge = 0) {
  const json = Buffer.from(JSON.stringify(body))
  const gzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? '')) && json.length > 1024
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store',
    ...(gzip ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : {}),
  })
  res.end(gzip ? gzipSync(json) : json)
}

/** CORS_ORIGINS: comma-separated origins allowed to call the API, e.g. https://user.github.io */
function corsAllowed(origin: string): boolean {
  const list = (process.env.CORS_ORIGINS ?? '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean)
  return list.includes('*') || list.includes(origin)
}

/** Handles /api/* requests. Returns false for anything else. */
export async function handleApi(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://local')
  if (!url.pathname.startsWith('/api/')) return false
  // A page served from elsewhere (GitHub Pages) may read the API if its origin is listed.
  const origin = req.headers.origin
  if (origin && corsAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Allow-Headers': 'Accept', 'Access-Control-Max-Age': '86400' })
    res.end()
    return true
  }
  if (req.method !== 'GET') {
    send(req, res, 405, { error: 'Yalnızca GET' })
    return true
  }

  const tile = url.pathname.match(/^\/api\/traffic-tile\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})\.png$/)
  if (tile) {
    try {
      const [z, x, y] = tile.slice(1).map(Number)
      const body = z >= 6 && z <= 18 ? await trafficTile(z, x, y, url.searchParams.get('dark') === '1') : null
      if (!body) return send(req, res, 404, { error: 'Trafik katmanı kapalı' }), true
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=120' })
      res.end(body)
    } catch (error) {
      send(req, res, 502, { error: error instanceof Error ? error.message : 'Sunucu hatası' })
    }
    return true
  }

  const r = await answer(url.pathname, url.searchParams)
  send(req, res, r.status, r.body, r.maxAge)
  return true
}
