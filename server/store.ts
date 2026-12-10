// What the collector learns: how long each stretch between two stops takes at each hour,
// every trip, every layover at a terminal, where buses park off their routes (garages),
// and how fast traffic usually moves on each street.
//
// Writes are queued and handed to a backend in batches: SQLite on the server
// (server/sqlite.ts), memory + IndexedDB in the browser (src/engine/worker.ts), or plain
// memory when neither is set up.

import { trClock } from './clock.ts'

const KEEP_DAYS = 60
/** Rolling statistics forget slowly: the newest ~60 trips of a stretch at an hour count. */
export const WINDOW = 60

export type SegmentObs = { route: string; dir: string; seg: number; t: number; secs: number; bus: string }
export type Trip = { bus: string; plate: string; route: string; dir: string; start: number; end: number; scheduled: string | null; delay: number | null }
export type Layover = { bus: string; route: string; dir: string; stop: string; arrive: number; depart: number }
export type Park = { bus: string; lat: number; lng: number; t: number }
export type TripRow = { bus: string; start: number; end: number; delay: number | null; day: number; hour: number }
export type LayoverRow = { bus: string; arrive: number; depart: number }
export type CellBase = { cell: string; hist: number[]; n: number }

/** Rolling log-normal statistics of one stretch at one hour: n, Σln(s), Σln(s)². */
export type SegStat = [n: number, s1: number, s2: number]
export type StatRow = { seg: number; day: number; hour: number; n: number; s1: number; s2: number }

/** One flush: everything queued since the last one, with day type and hour worked out. */
export type Batch = {
  segments: (SegmentObs & { day: number; hour: number })[]
  trips: (Trip & { day: number; hour: number })[]
  layovers: Layover[]
  parks: Park[]
  cells: CellBase[]
}

/** Where the learnt data is kept. */
export type StoreBackend = {
  persistent: boolean
  stats(route: string, dir: string): StatRow[]
  trips(route: string, dir: string, since: number): TripRow[]
  layovers(route: string, dir: string, since: number): LayoverRow[]
  parks(since: number): Park[]
  cells(): CellBase[]
  counts(): { segments: number; trips: number; layovers: number; since: number | null }
  write(batch: Batch): void
  prune(cutoff: number): void
  close(): void
}

export const statKey = (seg: number, day: number, hour: number) => `${seg}|${day}|${hour}`

export function bump(stat: SegStat | undefined, secs: number): SegStat {
  const l = Math.log(secs)
  if (!stat) return [1, l, l * l]
  const [n, s1, s2] = stat
  const k = Math.min(n, WINDOW - 1) / n
  return [Math.min(n, WINDOW - 1) + 1, s1 * k + l, s2 * k + l * l]
}

// ── In-memory backend (also the browser's, with snapshots to IndexedDB) ─────

export type MemorySnapshot = {
  v: 1
  stats: [string, [string, SegStat][]][]
  trips: (Trip & { day: number; hour: number })[]
  layovers: Layover[]
  parks: Park[]
  cells: CellBase[]
  segments: number
  since: number | null
}

export type MemoryBackend = StoreBackend & {
  snapshot(): MemorySnapshot
  restore(s: MemorySnapshot): void
}

export function memoryBackend(persistent = false): MemoryBackend {
  /** route|dir → statKey → stat */
  let stats = new Map<string, Map<string, SegStat>>()
  let trips: (Trip & { day: number; hour: number })[] = []
  let layovers: Layover[] = []
  let parks: Park[] = []
  let cells = new Map<string, CellBase>()
  let segments = 0
  let since: number | null = null

  return {
    persistent,
    stats(route, dir) {
      const out: StatRow[] = []
      for (const [k, [n, s1, s2]] of stats.get(`${route}|${dir}`) ?? []) {
        const [seg, day, hour] = k.split('|').map(Number)
        out.push({ seg, day, hour, n, s1, s2 })
      }
      return out
    },
    trips: (route, dir, from) => trips.filter((t) => t.route === route && t.dir === dir && t.start > from).map(({ bus, start, end, delay, day, hour }) => ({ bus, start, end, delay, day, hour })),
    layovers: (route, dir, from) => layovers.filter((l) => l.route === route && l.dir === dir && l.depart > from).map(({ bus, arrive, depart }) => ({ bus, arrive, depart })),
    parks: (from) => parks.filter((p) => p.t > from),
    cells: () => [...cells.values()],
    counts: () => ({ segments, trips: trips.length, layovers: layovers.length, since }),
    write(b) {
      for (const o of b.segments) {
        const line = `${o.route}|${o.dir}`
        const m = stats.get(line) ?? new Map<string, SegStat>()
        const k = statKey(o.seg, o.day, o.hour)
        m.set(k, bump(m.get(k), o.secs))
        stats.set(line, m)
        segments++
        since ??= o.t
      }
      trips.push(...b.trips)
      layovers.push(...b.layovers)
      parks.push(...b.parks)
      for (const c of b.cells) cells.set(c.cell, c)
    },
    prune(cutoff) {
      trips = trips.filter((t) => t.start >= cutoff)
      layovers = layovers.filter((l) => l.depart >= cutoff)
      parks = parks.filter((p) => p.t >= cutoff)
    },
    close() {},
    snapshot: () => ({
      v: 1,
      stats: [...stats].map(([line, m]) => [line, [...m]]),
      trips,
      layovers,
      parks,
      cells: [...cells.values()],
      segments,
      since,
    }),
    restore(s) {
      if (s?.v !== 1) return
      stats = new Map(s.stats.map(([line, entries]) => [line, new Map(entries)]))
      trips = s.trips ?? []
      layovers = s.layovers ?? []
      parks = s.parks ?? []
      cells = new Map((s.cells ?? []).map((c) => [c.cell, c]))
      segments = s.segments ?? 0
      since = s.since ?? null
    },
  }
}

let backend: StoreBackend = memoryBackend()

export function setStoreBackend(b: StoreBackend) {
  backend = b
  statCache.clear()
  tripCache.clear()
}

// ── Queued writes, cached reads ──────────────────────────────────────────────

const queue = { segments: [] as SegmentObs[], trips: [] as Trip[], layovers: [] as Layover[], parks: [] as Park[], cells: new Map<string, { hist: number[]; n: number }>() }
const statCache = new Map<string, Map<string, SegStat>>()
const tripCache = new Map<string, { at: number; rows: TripRow[] }>()

export const store = {
  addSegment(o: SegmentObs) {
    queue.segments.push(o)
    const c = trClock(o.t)
    const stats = statCache.get(`${o.route}|${o.dir}`)
    if (stats) {
      const key = statKey(o.seg, c.dayType, c.hour)
      stats.set(key, bump(stats.get(key), o.secs))
    }
  },
  addTrip(o: Trip) {
    queue.trips.push(o)
    tripCache.delete(`${o.route}|${o.dir}`)
  },
  addLayover(o: Layover) {
    queue.layovers.push(o)
  },
  addPark(o: Park) {
    queue.parks.push(o)
  },
  saveCell(cell: string, hist: number[], n: number) {
    queue.cells.set(cell, { hist, n })
  },

  /** Rolling stretch statistics of a line, loaded once and then kept up to date in memory. */
  segmentStats(route: string, dir: string): Map<string, SegStat> {
    const key = `${route}|${dir}`
    let stats = statCache.get(key)
    if (stats) return stats
    stats = new Map()
    for (const r of backend.stats(route, dir)) stats.set(statKey(r.seg, r.day, r.hour), [r.n, r.s1, r.s2])
    // Observations still in the queue are not in the backend yet.
    for (const o of queue.segments) {
      if (o.route !== route || o.dir !== dir) continue
      const c = trClock(o.t)
      const k = statKey(o.seg, c.dayType, c.hour)
      stats.set(k, bump(stats.get(k), o.secs))
    }
    statCache.set(key, stats)
    return stats
  },

  trips(route: string, dir: string, since: number): TripRow[] {
    const key = `${route}|${dir}`
    const hit = tripCache.get(key)
    if (hit && Date.now() - hit.at < 5 * 60_000) return hit.rows
    const rows = backend.trips(route, dir, since)
    tripCache.set(key, { at: Date.now(), rows })
    return rows
  },

  layovers: (route: string, dir: string, since: number): LayoverRow[] => backend.layovers(route, dir, since),

  parks: (since: number): Park[] => [...backend.parks(since), ...queue.parks],

  cells: (): CellBase[] => backend.cells(),

  summary() {
    const c = backend.counts()
    return {
      segments: c.segments + queue.segments.length,
      trips: c.trips + queue.trips.length,
      layovers: c.layovers + queue.layovers.length,
      since: c.since,
      persistent: backend.persistent,
    }
  },

  flush() {
    const { segments, trips, layovers, parks, cells } = queue
    if (!segments.length && !trips.length && !layovers.length && !parks.length && !cells.size) return
    const batch: Batch = {
      segments: segments.map((o) => {
        const c = trClock(o.t)
        return { ...o, day: c.dayType, hour: c.hour }
      }),
      trips: trips.map((o) => {
        const c = trClock(o.start)
        return { ...o, day: c.dayType, hour: c.hour }
      }),
      layovers: [...layovers],
      parks: [...parks],
      cells: [...cells].map(([cell, v]) => ({ cell, hist: v.hist, n: v.n })),
    }
    segments.length = trips.length = layovers.length = parks.length = 0
    cells.clear()
    try {
      backend.write(batch)
    } catch (error) {
      console.warn('[store] yazılamadı:', error instanceof Error ? error.message : error)
    }
  },

  /** Drops raw rows older than KEEP_DAYS (the rolling statistics stay). */
  prune(now = Date.now()) {
    backend.prune(now - KEEP_DAYS * 86_400_000)
  },

  close() {
    try {
      store.flush()
      backend.close()
    } catch {
      // closing anyway
    }
  },
}
