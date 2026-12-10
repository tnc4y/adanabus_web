// The network: every line in both directions (shape, ordered stops, timetable), the stop
// catalogue built from them, and a spatial index of stops for "what is near here".
// Shapes change rarely, so they are fetched once and refreshed every few hours; the
// whole network is kept on disk so a restart does not have to fetch ~200 lines again.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { distance, polyline, project, type LatLng, type Polyline } from '../src/lib/geo.ts'
import type { Direction, LineStop, RouteInfo, Schedule, Stop } from '../src/lib/types.ts'
import { adana, kk, pool, type KkBus, type KkPath } from './upstream.ts'
import { cached, num, type Cached } from './util.ts'

const CACHE_DIR = path.resolve(process.cwd(), '.cache')
const NETWORK_FILE = path.join(CACHE_DIR, 'network.json')
const STOPS_FILE = path.join(CACHE_DIR, 'stops.json')
export const SHAPE_MAX_AGE = 6 * 3600_000

// ── Routes ───────────────────────────────────────────────────────────────────

const routeCache = new Map<string, Cached<RouteInfo[]>>()

export function loadRoutes(): Promise<RouteInfo[]> {
  return cached(routeCache, 'all', 30 * 60_000, async () => {
    const raw = await adana.routes()
    const byCode = new Map<string, RouteInfo>()
    for (const r of raw) {
      if (r.IsDeleted === '1' || r.Active === '0' || !r.DisplayRouteCode) continue
      const dir = r.Direction === '1' ? '1' : '0'
      const entry = byCode.get(r.DisplayRouteCode) ?? { code: r.DisplayRouteCode, name: '', directions: [] }
      if (!entry.directions.some((d) => d.dir === dir)) {
        entry.directions.push({ dir, name: r.Name.trim(), firstStopId: r.FirstStopId, lastStopId: r.LastStopId, id: String(r.Id) })
      }
      byCode.set(r.DisplayRouteCode, entry)
    }
    const list = [...byCode.values()]
    for (const r of list) {
      r.directions.sort((a, b) => a.dir.localeCompare(b.dir))
      r.name = r.directions[0]?.name ?? r.code
    }
    return list.sort((a, b) => a.code.localeCompare(b.code, 'tr', { numeric: true }))
  })
}

export async function allKeys(): Promise<string[]> {
  const routes = await loadRoutes()
  return routes.flatMap((r) => r.directions.map((d) => `${r.code}|${d.dir}`))
}

// ── Geometry ─────────────────────────────────────────────────────────────────

export type Geometry = {
  key: string
  route: string
  dir: Direction
  signature: string
  line: Polyline
  /** [lng, lat] pairs, for the browser. */
  shape: [number, number][]
  stops: LineStop[]
  schedule: Schedule
  headSign: string
  fetchedAt: number
}

const geometries = new Map<string, Geometry>()
const inflight = new Map<string, Promise<{ geo: Geometry; buses: KkBus[] } | null>>()

function parseSchedule(path: KkPath): Schedule {
  const out: Schedule = { weekday: [], saturday: [], sunday: [] }
  for (const s of path.scheduleList ?? []) {
    const d = s.description ?? ''
    const times = (s.timeList ?? []).map((t) => t.departureTime.slice(0, 5)).filter((t) => /^\d\d:\d\d$/.test(t))
    // "MTWTFss": capital letters are the days it runs on (Mon…Sun).
    const isUpper = (i: number) => d[i] !== undefined && d[i] === d[i].toUpperCase() && d[i] !== d[i].toLowerCase()
    if ([0, 1, 2, 3, 4].some(isUpper)) out.weekday.push(...times)
    if (isUpper(5)) out.saturday.push(...times)
    if (isUpper(6)) out.sunday.push(...times)
  }
  for (const k of ['weekday', 'saturday', 'sunday'] as const) out[k] = [...new Set(out[k])].sort()
  return out
}

function build(key: string, route: string, dir: Direction, points: LatLng[], rawStops: { id: string; name: string; lat: number; lng: number; seq: number; routes: string[] }[], schedule: Schedule, headSign: string, fetchedAt: number): Geometry {
  const line = polyline(points)
  const stops: LineStop[] = []
  let hint = 0
  for (const s of rawStops) {
    // Stops come in order, so each one is searched for after the previous one.
    const proj = line.points.length > 1 ? project(line, s, hint) : null
    const along = proj ? Math.max(proj.along, hint) : 0
    hint = along
    stops.push({ ...s, along: Math.round(along) })
  }
  return {
    key,
    route,
    dir,
    signature: `${points.length}|${points[0]?.lat}|${points.at(-1)?.lng}|${rawStops.length}`,
    line,
    shape: line.points.map((p) => [Number(p.lng.toFixed(6)), Number(p.lat.toFixed(6))]),
    stops,
    schedule,
    headSign,
    fetchedAt,
  }
}

function fromPath(route: string, dir: Direction, p: KkPath, now: number): Geometry {
  const key = `${route}|${dir}`
  const points = p.pointList
    .map((x) => ({ lat: num(x.lat), lng: num(x.lng), seq: Number(x.seq) }))
    .filter((x): x is { lat: number; lng: number; seq: number } => x.lat !== null && x.lng !== null)
    .sort((a, b) => a.seq - b.seq)
    .map(({ lat, lng }) => ({ lat, lng }))
  const stops = [...p.busStopList]
    .sort((a, b) => Number(a.seq) - Number(b.seq))
    .map((s) => ({
      id: s.stopId,
      name: s.stopName?.trim() || `Durak ${s.stopId}`,
      lat: num(s.lat) ?? NaN,
      lng: num(s.lng) ?? NaN,
      seq: Number(s.seq),
      routes: (s.routes ?? '')
        .split(',')
        .map((r) => r.trim())
        .filter((r) => r && r.length <= 5),
    }))
    .filter((s) => s.id && Number.isFinite(s.lat) && Number.isFinite(s.lng))
  return build(key, route, dir, points, stops, parseSchedule(p), p.headSign?.trim() ?? '', now)
}

/**
 * Fetches a line's full path (shape, stops, timetable and its buses). The buses come
 * along for free, so callers get them too.
 */
export function fetchGeometry(route: string, dir: Direction): Promise<{ geo: Geometry; buses: KkBus[] } | null> {
  const key = `${route}|${dir}`
  const running = inflight.get(key)
  if (running) return running
  const job = (async () => {
    const p = await kk.path(route, dir)
    if (!p || !p.pointList?.length) return null
    const geo = fromPath(route, dir, p, Date.now())
    const old = geometries.get(key)
    if (!old || old.signature !== geo.signature || JSON.stringify(old.schedule) !== JSON.stringify(geo.schedule)) {
      geometries.set(key, geo)
      catalogDirty = true
      scheduleSave()
    } else {
      old.fetchedAt = geo.fetchedAt
      old.headSign = geo.headSign
    }
    return { geo: geometries.get(key)!, buses: p.busList ?? [] }
  })().finally(() => inflight.delete(key))
  inflight.set(key, job)
  return job
}

export const geometryOf = (key: string) => geometries.get(key)
export const allGeometries = () => [...geometries.values()]

/** The geometry, fetched if missing; refreshed in the background when old. */
export async function geometry(route: string, dir: Direction): Promise<Geometry | null> {
  const key = `${route}|${dir}`
  const have = geometries.get(key)
  if (have) {
    if (Date.now() - have.fetchedAt > SHAPE_MAX_AGE) void fetchGeometry(route, dir).catch(() => {})
    return have
  }
  return (await fetchGeometry(route, dir))?.geo ?? null
}

/** The other direction of the same line, when it ends where this one starts. */
export function partnerOf(geo: Geometry): Geometry | null {
  const other = geometries.get(`${geo.route}|${geo.dir === '0' ? '1' : '0'}`)
  const first = geo.stops[0]
  const otherLast = other?.stops.at(-1)
  if (!other || !first || !otherLast) return null
  return distance(first, otherLast) < 450 ? other : null
}

// ── Persistence ──────────────────────────────────────────────────────────────

type SavedLine = {
  route: string
  dir: Direction
  fetchedAt: number
  headSign: string
  schedule: Schedule
  points: number[]
  stops: Omit<LineStop, 'along'>[]
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
function scheduleSave() {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    saveNetwork()
  }, 30_000)
  saveTimer.unref?.()
}

export function saveNetwork() {
  const lines: SavedLine[] = [...geometries.values()].map((g) => ({
    route: g.route,
    dir: g.dir,
    fetchedAt: g.fetchedAt,
    headSign: g.headSign,
    schedule: g.schedule,
    points: g.line.points.flatMap((p) => [Number(p.lat.toFixed(6)), Number(p.lng.toFixed(6))]),
    stops: g.stops.map(({ along: _along, ...s }) => s),
  }))
  try {
    mkdirSync(CACHE_DIR, { recursive: true })
    writeFileSync(NETWORK_FILE, JSON.stringify({ version: 1, savedAt: Date.now(), lines }))
  } catch {
    // read-only disk: fine, it lives in memory
  }
  if (catalogDirty) rebuildCatalog()
}

let loaded = false
export function loadSavedNetwork() {
  if (loaded) return
  loaded = true
  try {
    if (!existsSync(NETWORK_FILE)) return
    const json = JSON.parse(readFileSync(NETWORK_FILE, 'utf8')) as { version: number; lines: SavedLine[] }
    if (json.version !== 1) return
    for (const l of json.lines) {
      const points: LatLng[] = []
      for (let i = 0; i + 1 < l.points.length; i += 2) points.push({ lat: l.points[i], lng: l.points[i + 1] })
      const key = `${l.route}|${l.dir}`
      geometries.set(key, build(key, l.route, l.dir, points, l.stops, l.schedule, l.headSign, l.fetchedAt))
    }
    catalogDirty = true
  } catch {
    // a broken file is simply rebuilt
  }
}

/** Fetches every line that is missing or old. Runs in the background at start-up. */
export async function refreshNetwork(onLine?: (geo: Geometry, buses: KkBus[]) => void) {
  const keys = await allKeys()
  const now = Date.now()
  const todo = keys.filter((k) => {
    const g = geometries.get(k)
    return !g || now - g.fetchedAt > SHAPE_MAX_AGE
  })
  await pool(todo, 3, async (key) => {
    const [route, dir] = key.split('|') as [string, Direction]
    try {
      const got = await fetchGeometry(route, dir)
      if (got) onLine?.(got.geo, got.buses)
    } catch {
      // one line failing does not stop the others
    }
  })
  if (todo.length) saveNetwork()
  else if (catalogDirty) rebuildCatalog()
}

// ── Stop catalogue and spatial index ─────────────────────────────────────────

let catalog: { stops: Stop[]; updatedAt: number } | null = null
let catalogDirty = false
const grid = new Map<string, Stop[]>()
const CELL = 0.005 // ≈ 450–550 m

const gridKey = (lat: number, lng: number) => `${Math.floor(lat / CELL)}:${Math.floor(lng / CELL)}`

function index(stops: Stop[]) {
  grid.clear()
  for (const s of stops) {
    const k = gridKey(s.lat, s.lng)
    const list = grid.get(k) ?? []
    list.push(s)
    grid.set(k, list)
  }
}

function rebuildCatalog() {
  catalogDirty = false
  const byId = new Map<string, Stop>()
  for (const g of geometries.values()) {
    for (const s of g.stops) {
      const prev = byId.get(s.id)
      const routes = new Set([...(prev?.routes ?? []), ...s.routes, g.route])
      byId.set(s.id, { id: s.id, name: s.name, lat: s.lat, lng: s.lng, routes: [...routes].sort((a, b) => a.localeCompare(b, 'tr', { numeric: true })) })
    }
  }
  if (byId.size === 0) return
  const previous = readCatalogFile()
  // Keep the old catalogue if this one looks badly incomplete (upstream hiccup).
  if (previous && byId.size < previous.stops.length * 0.6) return
  catalog = { stops: [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'tr')), updatedAt: Date.now() }
  index(catalog.stops)
  try {
    mkdirSync(CACHE_DIR, { recursive: true })
    writeFileSync(STOPS_FILE, JSON.stringify(catalog))
  } catch {
    // memory only
  }
}

function readCatalogFile(): { stops: Stop[]; updatedAt: number } | null {
  try {
    if (existsSync(STOPS_FILE)) return JSON.parse(readFileSync(STOPS_FILE, 'utf8'))
  } catch {
    // ignore
  }
  return null
}

export function stopCatalog(): { stops: Stop[]; updatedAt: number } | null {
  if (catalogDirty && geometries.size > 0) rebuildCatalog()
  if (!catalog) {
    catalog = readCatalogFile()
    if (catalog) index(catalog.stops)
  }
  return catalog
}

export function stopById(id: string): Stop | undefined {
  return stopCatalog()?.stops.find((s) => s.id === id)
}

/** Stops within `radius` metres of `p`, nearest first. */
export function stopsNear(p: LatLng, radius: number): { stop: Stop; d: number }[] {
  if (!stopCatalog()) return []
  const span = Math.ceil(radius / 450) + 1
  const ci = Math.floor(p.lat / CELL)
  const cj = Math.floor(p.lng / CELL)
  const out: { stop: Stop; d: number }[] = []
  for (let i = ci - span; i <= ci + span; i++) {
    for (let j = cj - span; j <= cj + span; j++) {
      for (const s of grid.get(`${i}:${j}`) ?? []) {
        const d = distance(p, s)
        if (d <= radius) out.push({ stop: s, d })
      }
    }
  }
  return out.sort((a, b) => a.d - b.d)
}
