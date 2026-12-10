// The server's store backend: SQLite built into Node (node:sqlite), in .cache/adanabus.db.

import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { memoryBackend, WINDOW, type CellBase, type LayoverRow, type Park, type StatRow, type StoreBackend, type TripRow } from './store.ts'

const FILE = path.resolve(process.cwd(), '.cache', 'adanabus.db')

export function sqliteBackend(): StoreBackend {
  let db: DatabaseSync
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
    return memoryBackend()
  }

  return {
    persistent: true,
    stats: (route, dir) => db.prepare('SELECT seg, day, hour, n, s1, s2 FROM segment_stats WHERE route = ? AND dir = ?').all(route, dir) as StatRow[],
    trips: (route, dir, since) => db.prepare('SELECT bus, start, end, delay, day, hour FROM trips WHERE route = ? AND dir = ? AND start > ?').all(route, dir, since) as TripRow[],
    layovers: (route, dir, since) => db.prepare('SELECT bus, arrive, depart FROM layovers WHERE route = ? AND dir = ? AND depart > ?').all(route, dir, since) as LayoverRow[],
    parks: (since) => db.prepare('SELECT bus, lat, lng, t FROM parks WHERE t > ?').all(since) as Park[],
    cells() {
      const rows = db.prepare('SELECT cell, hist, n FROM cell_base').all() as { cell: string; hist: string; n: number }[]
      return rows.map((r): CellBase => ({ cell: r.cell, hist: JSON.parse(r.hist) as number[], n: r.n }))
    },
    counts() {
      const seg = db.prepare('SELECT COUNT(*) AS c, MIN(t) AS since FROM segment_obs').get() as { c: number; since: number | null }
      const trips = db.prepare('SELECT COUNT(*) AS c FROM trips').get() as { c: number }
      const lay = db.prepare('SELECT COUNT(*) AS c FROM layovers').get() as { c: number }
      return { segments: seg.c, trips: trips.c, layovers: lay.c, since: seg.since }
    },
    write(b) {
      const insSeg = db.prepare('INSERT INTO segment_obs VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      const upStat = db.prepare(`
        INSERT INTO segment_stats (route, dir, seg, day, hour, n, s1, s2) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT (route, dir, seg, day, hour) DO UPDATE SET
          n = MIN(n, ${WINDOW - 1}) + 1,
          s1 = s1 * (MIN(n, ${WINDOW - 1}) * 1.0 / n) + excluded.s1,
          s2 = s2 * (MIN(n, ${WINDOW - 1}) * 1.0 / n) + excluded.s2`)
      const insTrip = db.prepare('INSERT INTO trips VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      const insLay = db.prepare('INSERT INTO layovers VALUES (?, ?, ?, ?, ?, ?)')
      const insPark = db.prepare('INSERT INTO parks VALUES (?, ?, ?, ?)')
      const upCell = db.prepare('INSERT INTO cell_base (cell, hist, n) VALUES (?, ?, ?) ON CONFLICT (cell) DO UPDATE SET hist = excluded.hist, n = excluded.n')
      try {
        db.exec('BEGIN')
        for (const o of b.segments) {
          const l = Math.log(o.secs)
          insSeg.run(o.route, o.dir, o.seg, o.day, o.hour, Math.round(o.t), Math.round(o.secs * 10) / 10, o.bus)
          upStat.run(o.route, o.dir, o.seg, o.day, o.hour, l, l * l)
        }
        for (const o of b.trips) insTrip.run(o.bus, o.plate, o.route, o.dir, o.day, o.hour, Math.round(o.start), Math.round(o.end), o.scheduled, o.delay)
        for (const o of b.layovers) insLay.run(o.bus, o.route, o.dir, o.stop, Math.round(o.arrive), Math.round(o.depart))
        for (const o of b.parks) insPark.run(o.bus, o.lat, o.lng, Math.round(o.t))
        for (const c of b.cells) upCell.run(c.cell, JSON.stringify(c.hist), c.n)
        db.exec('COMMIT')
      } catch (error) {
        try {
          db.exec('ROLLBACK')
        } catch {
          // already rolled back
        }
        throw error
      }
    },
    prune(cutoff) {
      db.prepare('DELETE FROM segment_obs WHERE t < ?').run(cutoff)
      db.prepare('DELETE FROM trips WHERE start < ?').run(cutoff)
      db.prepare('DELETE FROM layovers WHERE depart < ?').run(cutoff)
      db.prepare('DELETE FROM parks WHERE t < ?').run(cutoff)
    },
    close() {
      db.close()
    },
  }
}
