// The local API the web app talks to: /api/*. Used by the Vite dev server (vite.config.ts)
// and by the production server (server/index.ts). The data comes from the background
// collector (collector.ts → fleet.ts, eta.ts, traffic.ts) and the network (network.ts).

import type { IncomingMessage, ServerResponse } from 'node:http'
import { gzipSync } from 'node:zlib'

import { distance } from '../src/lib/geo.ts'
import type { Arrival, Direction, LineDetail, NearbyStop, PlannedArrival, StopArrivals } from '../src/lib/types.ts'
import { cityWanted, collectorStatus, pollLine, warming, watch } from './collector.ts'
import { busStatus, cityVehicles, departures, lastPolled, lineStats, lineVehicles, profileAt } from './fleet.ts'
import { geocode } from './geocode.ts'
import { allGeometries, geometry, geometryOf, loadRoutes, stopById, stopCatalog, stopsNear } from './network.ts'
import { plan } from './planner.ts'
import { store } from './store.ts'
import { knownSpeed } from './tracker.ts'
import { cityTraffic, lineTraffic } from './traffic.ts'
import { adana, kk } from './upstream.ts'
import { cached, flag, num, type Cached } from './util.ts'

// ── Lines ────────────────────────────────────────────────────────────────────

async function loadLine(route: string, dir: Direction): Promise<LineDetail | null> {
  const key = `${route}|${dir}`
  watch(key)
  if (!geometryOf(key)) await geometry(route, dir)
  if (Date.now() - lastPolled(key) > 9_000) {
    try {
      await pollLine(key)
    } catch (error) {
      // An older answer is still worth showing; with nothing at all, say why.
      if (!lastPolled(key)) throw error
    }
  }
  const geo = geometryOf(key)
  if (!geo) return null
  const now = Date.now()
  const { vehicles, ghosts } = lineVehicles(key, now)
  const deps = departures(geo, now)
  // A bus waiting at the first stop: its stop times follow from when it will leave.
  const withEtas = vehicles.map((v) => {
    if (v.phase !== 'terminal') return v
    const d = deps.find((x) => x.vehicleId === v.id)
    if (!d) return v
    const prof = profileAt(geo, d.at, now)
    const wait = Math.max(0, (d.at - now) / 1000)
    return { ...v, etas: prof.secs.map((s, i) => [i, Math.round(wait + s), Math.round(90 + prof.sigma[i])] as [number, number, number]).slice(1) }
  })
  return {
    route,
    dir,
    headSign: geo.headSign,
    stops: geo.stops,
    shape: geo.shape,
    length: Math.round(geo.line.length),
    vehicles: withEtas,
    ghosts,
    departures: deps.slice(0, 6),
    profile: profileAt(geo, now, now).secs,
    traffic: lineTraffic(geo, now),
    stats: lineStats(geo, now),
    schedule: geo.schedule,
    updatedAt: lastPolled(key) || now,
  }
}

// ── Stop arrivals ────────────────────────────────────────────────────────────

const arrivalCache = new Map<string, Cached<StopArrivals>>()

/** Buses that will come to this stop but have not left their first stop yet. */
function plannedAt(stopId: string, exclude: Set<string>, now: number): PlannedArrival[] {
  const out: PlannedArrival[] = []
  for (const geo of allGeometries()) {
    const idx = geo.stops.findIndex((s) => s.id === stopId)
    // The last stop of a line is where it ends: nobody boards there.
    if (idx < 0 || idx === geo.stops.length - 1) continue
    let added = 0
    for (const d of departures(geo, now, 120)) {
      if (d.vehicleId && exclude.has(d.vehicleId)) continue
      const prof = profileAt(geo, d.at, now)
      const minutes = Math.round((d.at + prof.secs[idx] * 1000 - now) / 60_000)
      if (minutes > 90) break
      out.push({ route: geo.route, dir: geo.dir, headSign: geo.headSign, minutes, source: d.source, plate: d.plate, departAt: d.at, scheduled: d.scheduled })
      if (++added >= 2) break
    }
  }
  return out.sort((a, b) => a.minutes - b.minutes).slice(0, 10)
}

function loadArrivals(stopId: string): Promise<StopArrivals> {
  return cached(arrivalCache, stopId, 8_000, async () => {
    const json = await kk.arrivals(stopId)
    const info = json.stopInfo
    const catalogStop = stopById(stopId)
    const now = Date.now()
    const arrivals: Arrival[] = (json.busList ?? [])
      .map((b): Arrival | null => {
        const lat = num(b.lat)
        const lng = num(b.lng)
        if (lat === null || lng === null) return null
        const known = knownSpeed(b.busId)
        const status = busStatus(b.busId, now)
        const dir = b.direction === '1' ? '1' : b.direction === '0' ? '0' : ''
        return {
          vehicleId: b.busId,
          plate: (b.plate ?? b.plateNumber ?? '').trim(),
          route: b.displayRouteCode ?? '',
          dir,
          headSign: (b.headSign ?? b.displayName ?? '').trim(),
          minutes: num(b.timeDiff),
          stopsAway: num(b.stopDiff),
          lat,
          lng,
          accessible: flag(b.disabledPerson),
          ac: flag(b.ac),
          bike: flag(b.bike),
          speedKmh: known.speedKmh,
          heading: num(b.bearing) ?? known.heading,
          phase: status?.phase ?? null,
          note: status?.note ?? null,
          phaseSince: status?.phaseSince ?? null,
        }
      })
      .filter((a): a is Arrival => a !== null)
      .sort((a, b) => (a.minutes ?? 999) - (b.minutes ?? 999) || (a.stopsAway ?? 999) - (b.stopsAway ?? 999))
    return {
      stop: {
        id: stopId,
        name: info?.busStopName?.trim() || catalogStop?.name || `Durak ${stopId}`,
        lat: num(info?.lat) ?? catalogStop?.lat ?? 0,
        lng: num(info?.lng) ?? catalogStop?.lng ?? 0,
      },
      arrivals,
      planned: plannedAt(stopId, new Set(arrivals.map((a) => a.vehicleId)), now),
      routes: (json.routeList ?? []).map((r) => ({
        code: r.displayRouteCode,
        name: (r.headSign || r.name || '').trim(),
        dir: r.direction === '1' ? '1' : r.direction === '0' ? '0' : '',
      })),
      updatedAt: now,
    }
  })
}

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

const isRoute = (v: string | null): v is string => !!v && /^[0-9A-Za-z]{1,8}$/.test(v)
const isDir = (v: string | null): v is Direction => v === '0' || v === '1'
const isStopId = (v: string | null): v is string => !!v && /^\d{1,9}$/.test(v)

/** "37.001,35.321" → point inside the Adana area, else null. */
function parsePoint(v: string | null): { lat: number; lng: number } | null {
  const [lat, lng] = (v ?? '').split(',').map((x) => Number.parseFloat(x))
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < 36.3 || lat > 37.8 || lng < 34.2 || lng > 36.6) return null
  return { lat, lng }
}

const cleanName = (v: string | null, fallback: string) => (v ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 80) || fallback

/** Handles /api/* requests. Returns false for anything else. */
/** CORS_ORIGINS: comma-separated origins allowed to call the API, e.g. https://user.github.io */
function corsAllowed(origin: string): boolean {
  const list = (process.env.CORS_ORIGINS ?? '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean)
  return list.includes('*') || list.includes(origin)
}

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
  const q = url.searchParams
  try {
    const tile = url.pathname.match(/^\/api\/traffic-tile\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})\.png$/)
    if (tile) {
      const [z, x, y] = tile.slice(1).map(Number)
      const body = z >= 6 && z <= 18 ? await trafficTile(z, x, y, q.get('dark') === '1') : null
      if (!body) return send(req, res, 404, { error: 'Trafik katmanı kapalı' }), true
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=120' })
      res.end(body)
      return true
    }

    switch (url.pathname) {
      case '/api/routes':
        send(req, res, 200, await loadRoutes(), 300)
        return true

      case '/api/line': {
        const route = q.get('route')
        const dir = q.get('dir')
        if (!isRoute(route) || !isDir(dir)) return send(req, res, 400, { error: 'route ve dir gerekli' }), true
        const line = await loadLine(route, dir)
        if (!line) return send(req, res, 404, { error: 'Hat bulunamadı' }), true
        send(req, res, 200, line)
        return true
      }

      case '/api/stop': {
        const id = q.get('id')
        if (!isStopId(id)) return send(req, res, 400, { error: 'id gerekli' }), true
        send(req, res, 200, await loadArrivals(id))
        return true
      }

      case '/api/stops': {
        const catalog = stopCatalog()
        if (!catalog) return send(req, res, 503, { error: 'Durak listesi hazırlanıyor, birazdan tekrar dene.' }), true
        send(req, res, 200, catalog.stops, 3600)
        return true
      }

      case '/api/nearby': {
        const lat = num(q.get('lat'))
        const lng = num(q.get('lng'))
        const radius = Math.min(3000, num(q.get('radius')) ?? 700)
        if (lat === null || lng === null) return send(req, res, 400, { error: 'lat ve lng gerekli' }), true
        const here = { lat, lng }
        let list: NearbyStop[]
        if (stopCatalog()) {
          list = stopsNear(here, radius)
            .slice(0, 30)
            .map(({ stop, d }) => ({ ...stop, distance: Math.round(d) }))
        } else {
          // No catalogue yet (first start): ask the city's own API.
          const raw = await adana.nearbyStops(lat, lng)
          list = raw
            .map((s) => ({ id: String(s.Id), name: s.Name.trim(), lat: num(s.Lat) ?? 0, lng: num(s.Lon) ?? 0, routes: [] as string[] }))
            .map((s) => ({ ...s, distance: Math.round(distance(here, s)) }))
            .filter((s) => s.distance <= radius)
            .sort((a, b) => a.distance - b.distance)
            .slice(0, 30)
        }
        send(req, res, 200, list)
        return true
      }

      case '/api/vehicles':
        cityWanted()
        send(req, res, 200, { vehicles: cityVehicles(), updatedAt: Date.now(), warming: warming() })
        return true

      case '/api/traffic':
        cityWanted()
        send(req, res, 200, cityTraffic())
        return true

      case '/api/plan': {
        const from = parsePoint(q.get('from'))
        const to = parsePoint(q.get('to'))
        if (!from || !to) return send(req, res, 400, { error: 'from ve to Adana içinde "enlem,boylam" olmalı' }), true
        send(req, res, 200, plan({ ...from, name: cleanName(q.get('fromName'), 'Başlangıç') }, { ...to, name: cleanName(q.get('toName'), 'Varış') }))
        return true
      }

      case '/api/geocode': {
        const text = q.get('q') ?? ''
        if (text.trim().length < 2) return send(req, res, 200, []), true
        send(req, res, 200, await geocode(text), 3600)
        return true
      }

      case '/api/status':
        send(req, res, 200, { collector: collectorStatus(), store: store.summary(), trafficTiles: !!process.env.TOMTOM_KEY?.trim(), now: Date.now() })
        return true

      default:
        send(req, res, 404, { error: 'Bilinmeyen uç nokta' })
        return true
    }
  } catch (error) {
    send(req, res, 502, { error: error instanceof Error ? error.message : 'Sunucu hatası' })
    return true
  }
}
