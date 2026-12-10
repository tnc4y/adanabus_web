// What the collector learns, kept on disk (SQLite, built into Node): how long each stretch
// between two stops takes at each hour, every trip, every layover at a terminal, where
// buses park off their routes (garages), and how fast traffic usually moves on each street.
//
// Writes are queued and flushed in one transaction every few seconds.

import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { trClock } from './clock.ts'

const FILE = path.resolve(process.cwd(), '.cache', 'adanabus.db')
const KEEP_DAYS = 60
/** Rolling statistics forget slowly: the newest ~60 trips of a stretch at an hour count. */
const WINDOW = 60

let db: DatabaseSync | null = null
let failed = false

function open(): DatabaseSync | null {
  if (db || failed) return db
  try {
    mkdirSync(path.dirname(FILE), { recursive: true })
    db = new DatabaseSync(FILE)
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS segment_obs (route TEXT, dir TEXT, seg INTEGER, day INTEGER, hour INTEGER, t INTEGER, secs REAL, bus TEXT);
      CREATE INDEX IF NOT EXISTS segment_obs_t ON segment_obs (t);
      CREATE TABLE IF NOT EXISTS segment_stats (
        route TEXT, dir TEXT, seg INTEGER, day INTEGER, hour INTEGER, n REAL, s1 REAL, s2 REAL,
        PRIMARY KEY (route, dir, seg, day, hour)
      );
      CREATE TABLE IF NOT EXISTS trips (bus TEXT, plate TEXT, route TEXT, dir TEXT, day INTEGER, hour INTEGER, start INTEGER, end INTEGER, scheduled TEXT, delay INTEGER);
      CREATE INDEX IF NOT EXISTS trips_route ON trips (route, dir, start);
      CREATE TABLE IF NOT EXISTS layovers (bus TEXT, route TEXT, dir TEXT, stop TEXT, arrive INTEGER, depart INTEGER);
      CREATE INDEX IF NOT EXISTS layovers_route ON layovers (route, dir, depart);
      CREATE TABLE IF NOT EXISTS parks (bus TEXT, lat REAL, lng REAL, t INTEGER);
      CREATE TABLE IF NOT EXISTS cell_base (cell TEXT PRIMARY KEY, hist TEXT, n INTEGER);
    `)
  } catch (error) {
    console.warn('[store] SQLite açılamadı, veri yalnızca bellekte tutulacak:', error instanceof Error ? error.message : error)
    failed = true
    db = null
  }
  return db
}

// ── Queued writes ────────────────────────────────────────────────────────────

type SegmentObs = { route: string; dir: string; seg: number; t: number; secs: number; bus: string }
type Trip = { bus: string; plate: string; route: string; dir: string; start: number; end: number; scheduled: string | null; delay: number | null }
type Layover = { bus: string; route: string; dir: string; stop: string; arrive: number; depart: number }
type Park = { bus: string; lat: number; lng: number; t: number }
export type TripRow = { bus: string; start: number; end: number; delay: number | null; day: number; hour: number }

const queue = { segments: [] as SegmentObs[], trips: [] as Trip[], layovers: [] as Layover[], parks: [] as Park[], cells: new Map<string, { hist: number[]; n: number }>() }

/** Rolling log-normal statistics of one stretch at one hour: n, Σln(s), Σln(s)². */
export type SegStat = [n: number, s1: number, s2: number]
const statCache = new Map<string, Map<string, SegStat>>()

export const statKey = (seg: number, day: number, hour: number) => `${seg}|${day}|${hour}`

function bump(stat: SegStat | undefined, secs: number): SegStat {
  const l = Math.log(secs)
  if (!stat) return [1, l, l * l]
  const [n, s1, s2] = stat
  const k = Math.min(n, WINDOW - 1) / n
  return [Math.min(n, WINDOW - 1) + 1, s1 * k + l, s2 * k + l * l]
}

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
    const d = open()
    if (d) {
      const rows = d.prepare('SELECT seg, day, hour, n, s1, s2 FROM segment_stats WHERE route = ? AND dir = ?').all(route, dir) as {
        seg: number
        day: number
        hour: number
        n: number
        s1: number
        s2: number
      }[]
      for (const r of rows) stats.set(statKey(r.seg, r.day, r.hour), [r.n, r.s1, r.s2])
    }
    // Observations still in the queue are not in the table yet.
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
    const d = open()
    const rows = d
      ? (d.prepare('SELECT bus, start, end, delay, day, hour FROM trips WHERE route = ? AND dir = ? AND start > ?').all(route, dir, since) as TripRow[])
      : []
    tripCache.set(key, { at: Date.now(), rows })
    return rows
  },

  layovers(route: string, dir: string, since: number) {
    const d = open()
    if (!d) return []
    return d.prepare('SELECT bus, arrive, depart FROM layovers WHERE route = ? AND dir = ? AND depart > ?').all(route, dir, since) as {
      bus: string
      arrive: number
      depart: number
    }[]
  },

  parks(since: number) {
    const d = open()
    const rows = d ? (d.prepare('SELECT bus, lat, lng, t FROM parks WHERE t > ?').all(since) as Park[]) : []
    return [...rows, ...queue.parks]
  },

  cells(): { cell: string; hist: number[]; n: number }[] {
    const d = open()
    if (!d) return []
    const rows = d.prepare('SELECT cell, hist, n FROM cell_base').all() as { cell: string; hist: string; n: number }[]
    return rows.map((r) => ({ cell: r.cell, hist: JSON.parse(r.hist) as number[], n: r.n }))
  },

  summary() {
    const d = open()
    if (!d) return { segments: 0, trips: 0, layovers: 0, since: null as number | null, persistent: false }
    const seg = d.prepare('SELECT COUNT(*) AS c, MIN(t) AS since FROM segment_obs').get() as { c: number; since: number | null }
    const trips = d.prepare('SELECT COUNT(*) AS c FROM trips').get() as { c: number }
    const lay = d.prepare('SELECT COUNT(*) AS c FROM layovers').get() as { c: number }
    return {
      segments: seg.c + queue.segments.length,
      trips: trips.c + queue.trips.length,
      layovers: lay.c + queue.layovers.length,
      since: seg.since,
      persistent: true,
    }
  },

  flush() {
    const d = open()
    if (!d) {
      // No disk: keep the queues from growing without bound.
      queue.segments.length = queue.trips.length = queue.layovers.length = queue.parks.length = 0
      queue.cells.clear()
      return
    }
    const { segments, trips, layovers, parks, cells } = queue
    if (!segments.length && !trips.length && !layovers.length && !parks.length && !cells.size) return
    const insSeg = d.prepare('INSERT INTO segment_obs VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    const upStat = d.prepare(`
      INSERT INTO segment_stats (route, dir, seg, day, hour, n, s1, s2) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT (route, dir, seg, day, hour) DO UPDATE SET
        n = MIN(n, ${WINDOW - 1}) + 1,
        s1 = s1 * (MIN(n, ${WINDOW - 1}) * 1.0 / n) + excluded.s1,
        s2 = s2 * (MIN(n, ${WINDOW - 1}) * 1.0 / n) + excluded.s2`)
    const insTrip = d.prepare('INSERT INTO trips VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    const insLay = d.prepare('INSERT INTO layovers VALUES (?, ?, ?, ?, ?, ?)')
    const insPark = d.prepare('INSERT INTO parks VALUES (?, ?, ?, ?)')
    const upCell = d.prepare('INSERT INTO cell_base (cell, hist, n) VALUES (?, ?, ?) ON CONFLICT (cell) DO UPDATE SET hist = excluded.hist, n = excluded.n')
    try {
      d.exec('BEGIN')
      for (const o of segments) {
        const c = trClock(o.t)
        const l = Math.log(o.secs)
        insSeg.run(o.route, o.dir, o.seg, c.dayType, c.hour, Math.round(o.t), Math.round(o.secs * 10) / 10, o.bus)
        upStat.run(o.route, o.dir, o.seg, c.dayType, c.hour, l, l * l)
      }
      for (const o of trips) {
        const c = trClock(o.start)
        insTrip.run(o.bus, o.plate, o.route, o.dir, c.dayType, c.hour, Math.round(o.start), Math.round(o.end), o.scheduled, o.delay)
      }
      for (const o of layovers) insLay.run(o.bus, o.route, o.dir, o.stop, Math.round(o.arrive), Math.round(o.depart))
      for (const o of parks) insPark.run(o.bus, o.lat, o.lng, Math.round(o.t))
      for (const [cell, v] of cells) upCell.run(cell, JSON.stringify(v.hist), v.n)
      d.exec('COMMIT')
    } catch (error) {
      try {
        d.exec('ROLLBACK')
      } catch {
        // already rolled back
      }
      console.warn('[store] yazılamadı:', error instanceof Error ? error.message : error)
    }
    segments.length = trips.length = layovers.length = parks.length = 0
    cells.clear()
  },

  /** Drops raw rows older than KEEP_DAYS (the rolling statistics stay). */
  prune(now = Date.now()) {
    const d = open()
    if (!d) return
    const cutoff = now - KEEP_DAYS * 86_400_000
    d.prepare('DELETE FROM segment_obs WHERE t < ?').run(cutoff)
    d.prepare('DELETE FROM trips WHERE start < ?').run(cutoff)
    d.prepare('DELETE FROM layovers WHERE depart < ?').run(cutoff)
    d.prepare('DELETE FROM parks WHERE t < ?').run(cutoff)
  },

  close() {
    try {
      store.flush()
      db?.close()
    } catch {
      // closing anyway
    }
    db = null
  },
}

const tripCache = new Map<string, { at: number; rows: TripRow[] }>()
