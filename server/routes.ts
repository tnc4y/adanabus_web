// The API the web app talks to (/api/*), as plain functions: a path and query in, a status
// and JSON body out. The Node server wraps it in HTTP (api.ts); in a static build the
// browser engine (src/engine/worker.ts) calls it directly. The data comes from the
// collector (collector.ts → fleet.ts, eta.ts, traffic.ts) and the network (network.ts).

import { distance } from '../src/lib/geo.ts'
import type { Arrival, Direction, LineDetail, NearbyStop, PlannedArrival, StopArrivals } from '../src/lib/types.ts'
import { cityWanted, collectorStatus, pollLine, warming, watch } from './collector.ts'
import { busStatus, cityVehicles, departures, lastPolled, lineStats, lineVehicles, profileAt } from './fleet.ts'
import { geocode } from './geocode.ts'
import { allGeometries, geometry, geometryOf, loadRoutes, loadSavedNetwork, stopById, stopCatalog, stopsNear } from './network.ts'
import { plan } from './planner.ts'
import { platform } from './platform.ts'
import { store } from './store.ts'
import { knownSpeed } from './tracker.ts'
import { cityTraffic, lineTraffic } from './traffic.ts'
import { adana, kk } from './upstream.ts'
import { cached, flag, num, type Cached } from './util.ts'

export type Reply = { status: number; body: unknown; maxAge?: number }

const reply = (status: number, body: unknown, maxAge = 0): Reply => ({ status, body, maxAge })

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
    const names = json.routeList?.length ? new Map<string, string>() : new Map((await loadRoutes().catch(() => [])).map((r) => [r.code, r.name]))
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
      routes: json.routeList?.length
        ? json.routeList.map((r) => ({
            code: r.displayRouteCode,
            name: (r.headSign || r.name || '').trim(),
            dir: r.direction === '1' ? '1' : r.direction === '0' ? '0' : '',
          }))
        : // Kentkart found nothing for this stop right now: the lines our catalogue knows stop here.
          (catalogStop?.routes ?? []).map((code) => ({ code, name: names.get(code) ?? '', dir: '' as const })),
      updatedAt: now,
    }
  })
}

// ── Requests ─────────────────────────────────────────────────────────────────

/** The stop catalogue, once the saved copy (on the first visit: the site's own data) has loaded. */
async function readyCatalog() {
  if (!stopCatalog()) await loadSavedNetwork()
  return stopCatalog()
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

/** Answers one /api/* request (GET). */
export async function answer(path: string, q: URLSearchParams): Promise<Reply> {
  try {
    return await route(path, q)
  } catch (error) {
    return reply(502, { error: error instanceof Error ? error.message : 'Sunucu hatası' })
  }
}

async function route(path: string, q: URLSearchParams): Promise<Reply> {
switch (path) {
    case '/api/routes':
      return reply(200, await loadRoutes(), 300)

    case '/api/line': {
      const route = q.get('route')
      const dir = q.get('dir')
      if (!isRoute(route) || !isDir(dir)) return reply(400, { error: 'route ve dir gerekli' })
      const line = await loadLine(route, dir)
      if (!line) return reply(404, { error: 'Hat bulunamadı' })
      return reply(200, line)
    }

    case '/api/stop': {
      const id = q.get('id')
      if (!isStopId(id)) return reply(400, { error: 'id gerekli' })
      await readyCatalog()
      return reply(200, await loadArrivals(id))
    }

    case '/api/stops': {
      const catalog = await readyCatalog()
      if (!catalog) return reply(503, { error: 'Durak listesi hazırlanıyor, birazdan tekrar dene.' })
      return reply(200, catalog.stops, 3600)
    }

    case '/api/nearby': {
      const lat = num(q.get('lat'))
      const lng = num(q.get('lng'))
      const radius = Math.min(3000, num(q.get('radius')) ?? 700)
      if (lat === null || lng === null) return reply(400, { error: 'lat ve lng gerekli' })
      const here = { lat, lng }
      let list: NearbyStop[]
      if (await readyCatalog()) {
        list = stopsNear(here, radius)
          .slice(0, 30)
          .map(({ stop, d }) => ({ ...stop, distance: Math.round(d) }))
      } else if (platform().env('ADANA_EMAIL')) {
        // No catalogue yet (a server's first start): ask the city's own API.
        const raw = await adana.nearbyStops(lat, lng)
        list = raw
          .map((s) => ({ id: String(s.Id), name: s.Name.trim(), lat: num(s.Lat) ?? 0, lng: num(s.Lon) ?? 0, routes: [] as string[] }))
          .map((s) => ({ ...s, distance: Math.round(distance(here, s)) }))
          .filter((s) => s.distance <= radius)
          .sort((a, b) => a.distance - b.distance)
          .slice(0, 30)
      } else {
        return reply(503, { error: 'Durak listesi hazırlanıyor, birazdan tekrar dene.' })
      }
      return reply(200, list)
    }

    case '/api/vehicles':
      cityWanted()
      return reply(200, { vehicles: cityVehicles(), updatedAt: Date.now(), warming: warming() })

    case '/api/traffic':
      cityWanted()
      return reply(200, cityTraffic())

    case '/api/plan': {
      const from = parsePoint(q.get('from'))
      const to = parsePoint(q.get('to'))
      if (!from || !to) return reply(400, { error: 'from ve to Adana içinde "enlem,boylam" olmalı' })
      return reply(200, plan({ ...from, name: cleanName(q.get('fromName'), 'Başlangıç') }, { ...to, name: cleanName(q.get('toName'), 'Varış') }))
    }

    case '/api/geocode': {
      const text = q.get('q') ?? ''
      if (text.trim().length < 2) return reply(200, [])
      return reply(200, await geocode(text), 3600)
    }

    case '/api/status':
      return reply(200, { collector: collectorStatus(), store: store.summary(), trafficTiles: !!platform().env('TOMTOM_KEY').trim(), now: Date.now() })

    default:
      return reply(404, { error: 'Bilinmeyen uç nokta' })
  }

}
