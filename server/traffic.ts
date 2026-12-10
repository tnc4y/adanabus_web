// Traffic from the buses themselves ("probe vehicles").
//
// No free live-traffic feed covers Adana, but ~300 buses drive its main streets all day
// and we already know where each one is every ~20 s. Every movement between two fixes is
// a measurement: metres driven along the street / seconds taken. Those measurements are
// pooled per street cell (~180 m, split by direction of travel), from every line that uses
// the street, so a slow stretch seen by line 114 also shows up on line 140.
//
//   live speed  = recent measurements (last 15 min, newer weigh more)
//   usual speed = 85th percentile of everything measured there (learnt over days)
//   level       = live / usual: ≥0.6 free · ≥0.4 moderate · ≥0.22 heavy · else jammed
//
// Buses stop at stops, which is not traffic: the time a movement spends passing a stop
// is reduced by a typical dwell, and standing still *at* a stop is never counted.

import type { Feature, FeatureCollection, LineString } from 'geojson'

import { bearing, pointAt, slice, type LatLng } from '../src/lib/geo.ts'
import type { LineTraffic, TrafficLevel, TrafficPiece } from '../src/lib/types.ts'
import { allGeometries, type Geometry } from './network.ts'
import { store } from './store.ts'
import type { Fix } from './tracker.ts'

const PIECE = 120 // m
const LIVE_WINDOW = 15 * 60_000
const HALF_LIFE = 6 * 60_000
const BIN = 5 // km/h per histogram bin
const BINS = 14 // 0–5 … 65+
const DEFAULT_REF = 30 // km/h, until a cell has learnt its own
const MIN_BASE = 40 // measurements before a cell trusts its own usual speed

type Piece = { from: number; to: number; cell: string }
const piecesCache = new WeakMap<Geometry, Piece[]>()

export function cellKey(p: LatLng, heading: number): string {
  const sector = Math.round((((heading % 360) + 360) % 360) / 45) % 8
  return `${Math.round(p.lat * 600)}:${Math.round(p.lng * 500)}:${sector}`
}

/** The line cut into ~120 m pieces, each with its street cell. */
export function piecesOf(geo: Geometry): Piece[] {
  let pieces = piecesCache.get(geo)
  if (pieces) return pieces
  pieces = []
  const L = geo.line.length
  for (let from = 0; from < L; from += PIECE) {
    const to = Math.min(L, from + PIECE)
    const a = pointAt(geo.line, from).point
    const b = pointAt(geo.line, to).point
    const mid = pointAt(geo.line, (from + to) / 2).point
    pieces.push({ from, to, cell: cellKey(mid, bearing(a, b)) })
  }
  piecesCache.set(geo, pieces)
  return pieces
}

// ── Measurements ─────────────────────────────────────────────────────────────

const live = new Map<string, { t: number; v: number }[]>()
const base = new Map<string, { hist: number[]; n: number }>()
const dirty = new Set<string>()
let baseLoaded = false

function loadBase() {
  if (baseLoaded) return
  baseLoaded = true
  for (const r of store.cells()) if (Array.isArray(r.hist) && r.hist.length === BINS) base.set(r.cell, { hist: r.hist, n: r.n })
}

function add(cell: string, t: number, kmh: number) {
  loadBase()
  const list = live.get(cell) ?? []
  list.push({ t, v: kmh })
  while (list.length > 40 || (list.length && t - list[0].t > LIVE_WINDOW)) list.shift()
  live.set(cell, list)
  const b = base.get(cell) ?? { hist: new Array<number>(BINS).fill(0), n: 0 }
  b.hist[Math.min(BINS - 1, Math.floor(kmh / BIN))]++
  b.n++
  if (b.n > 6000) {
    // Keep it adaptable: halve the history once it is big.
    b.hist = b.hist.map((x) => Math.floor(x / 2))
    b.n = b.hist.reduce((a, x) => a + x, 0)
  }
  base.set(cell, b)
  dirty.add(cell)
}

/** A bus moved from a0 to a1 (metres along) between t0 and t1, passing `stopsPassed` stops. */
export function observe(geo: Geometry, fix: Fix, stopsPassed: number) {
  const dt = (fix.t1 - fix.t0) / 1000
  if (dt < 8 || dt > 200) return
  const ds = fix.a1 - fix.a0
  if (ds < 0) return
  // Take a typical dwell off for every stop passed (doors open is not traffic).
  const effective = Math.max(dt * 0.5, dt - stopsPassed * 14)
  const kmh = Math.min(90, (ds / effective) * 3.6)
  const pieces = piecesOf(geo)
  const length = pieces.at(-1)?.to ?? 0
  // Around the terminals buses turn, wait and manoeuvre: that is not traffic.
  if (fix.a1 < TERMINAL_ZONE || fix.a0 > length - TERMINAL_ZONE) return
  const first = Math.floor(fix.a0 / PIECE)
  const last = Math.min(pieces.length - 1, Math.floor(fix.a1 / PIECE))
  for (let i = Math.max(0, first); i <= last; i++) add(pieces[i].cell, fix.t1, kmh)
}

const TERMINAL_ZONE = 250

/** A bus standing (or crawling) in traffic away from a stop: counts as a slow measurement. */
export function observeStanding(geo: Geometry, along: number, t: number, kmh: number) {
  const pieces = piecesOf(geo)
  if (along < TERMINAL_ZONE || along > (pieces.at(-1)?.to ?? 0) - TERMINAL_ZONE) return
  const p = pieces[Math.min(pieces.length - 1, Math.max(0, Math.floor(along / PIECE)))]
  if (p) add(p.cell, t, kmh)
}

export function flushTraffic() {
  for (const cell of dirty) {
    const b = base.get(cell)
    if (b) store.saveCell(cell, b.hist, b.n)
  }
  dirty.clear()
}

// ── Reading it back ──────────────────────────────────────────────────────────

/** Usual (free-flowing) bus speed in a cell: 85th percentile of what was measured. */
function usual(cell: string): number {
  loadBase()
  const b = base.get(cell)
  if (!b || b.n < MIN_BASE) return DEFAULT_REF
  let acc = 0
  const target = b.n * 0.85
  for (let i = 0; i < BINS; i++) {
    if (acc + b.hist[i] >= target) {
      const within = b.hist[i] ? (target - acc) / b.hist[i] : 0
      return Math.min(60, Math.max(15, (i + within) * BIN))
    }
    acc += b.hist[i]
  }
  return DEFAULT_REF
}

function liveSpeed(cell: string, now: number): { kmh: number; n: number } | null {
  const list = live.get(cell)
  if (!list?.length) return null
  let w = 0
  let sum = 0
  let n = 0
  for (const o of list) {
    const age = now - o.t
    if (age > LIVE_WINDOW || age < -60_000) continue
    const weight = Math.pow(0.5, age / HALF_LIFE)
    w += weight
    sum += weight * o.v
    n++
  }
  return n ? { kmh: sum / w, n } : null
}

export function levelOf(kmh: number, ref: number): TrafficLevel {
  const r = kmh / ref
  return r >= 0.6 ? 0 : r >= 0.4 ? 1 : r >= 0.22 ? 2 : 3
}

type CellState = { kmh: number; ref: number; level: TrafficLevel; n: number }

function cellState(cell: string, now: number): CellState | null {
  const l = liveSpeed(cell, now)
  if (!l) return null
  const ref = usual(cell)
  // One slow reading is not a jam: a bus pulling out or turning gives those too.
  const level = levelOf(l.kmh, ref)
  return { kmh: l.kmh, ref, level: l.n < 2 ? (Math.min(level, 1) as TrafficLevel) : level, n: l.n }
}

/** How much slower than usual a stretch between two stops is right now (1 = usual). */
export function stretchFactor(geo: Geometry, fromAlong: number, toAlong: number, now: number): number | null {
  let len = 0
  let slow = 0
  const pieces = piecesOf(geo)
  const last = Math.min(pieces.length - 1, Math.floor(toAlong / PIECE))
  for (let i = Math.max(0, Math.floor(fromAlong / PIECE)); i <= last; i++) {
    const p = pieces[i]
    if (p.to <= fromAlong || p.from >= toAlong) continue
    const s = cellState(p.cell, now)
    if (!s) continue
    const l = p.to - p.from
    len += l
    slow += l * Math.min(3, Math.max(1, s.ref / Math.max(3, s.kmh)))
  }
  return len >= (toAlong - fromAlong) * 0.5 && len > 0 ? slow / len : null
}

export function lineTraffic(geo: Geometry, now = Date.now()): LineTraffic {
  const pieces: TrafficPiece[] = []
  let covered = 0
  let levelSum = 0
  let delay = 0
  for (const p of piecesOf(geo)) {
    const s = cellState(p.cell, now)
    if (!s) continue
    const len = p.to - p.from
    covered += len
    levelSum += len * s.level
    if (s.level >= 1) delay += len / (Math.max(4, s.kmh) / 3.6) - len / (s.ref / 3.6)
    const prev = pieces.at(-1)
    if (prev && prev.level === s.level && Math.abs(prev.to - p.from) < 1) {
      prev.kmh = Math.round((prev.kmh * (prev.to - prev.from) + s.kmh * len) / (p.to - prev.from))
      prev.to = p.to
    } else pieces.push({ from: Math.round(p.from), to: Math.round(p.to), level: s.level, kmh: Math.round(s.kmh) })
  }
  const stopName = (along: number, after: boolean) => {
    const list = geo.stops
    if (after) return (list.find((s) => s.along >= along) ?? list.at(-1))?.name ?? ''
    let name = list[0]?.name ?? ''
    for (const s of list) if (s.along <= along) name = s.name
    return name
  }
  const slow = pieces
    .filter((p) => p.level >= 2 && p.to - p.from >= 200)
    .sort((a, b) => b.level - a.level || a.kmh - b.kmh)
    .slice(0, 3)
    .map((p) => ({ from: stopName(p.from, false), to: stopName(p.to, true), kmh: p.kmh, level: p.level }))
  return {
    pieces,
    level: covered > 0 ? (Math.round(levelSum / covered) as TrafficLevel) : null,
    delayMin: Math.round(delay / 60),
    coverage: geo.line.length > 0 ? Math.min(1, covered / geo.line.length) : 0,
    slow,
  }
}

// ── City-wide layer ──────────────────────────────────────────────────────────

let cityCache: { at: number; fc: FeatureCollection<LineString> } | null = null

/** Every street cell with live measurements, as coloured line pieces (one per cell). */
export function cityTraffic(now = Date.now()): FeatureCollection<LineString> {
  if (cityCache && now - cityCache.at < 30_000) return cityCache.fc
  const seen = new Set<string>()
  const features: Feature<LineString>[] = []
  for (const geo of allGeometries()) {
    for (const p of piecesOf(geo)) {
      if (seen.has(p.cell)) continue
      const s = cellState(p.cell, now)
      if (!s) continue
      seen.add(p.cell)
      const coords = slice(geo.line, p.from, p.to).map((q) => [Number(q.lng.toFixed(5)), Number(q.lat.toFixed(5))])
      features.push({ type: 'Feature', properties: { level: s.level, kmh: Math.round(s.kmh) }, geometry: { type: 'LineString', coordinates: coords } })
    }
  }
  cityCache = { at: now, fc: { type: 'FeatureCollection', features } }
  return cityCache.fc
}

export function sweepTraffic(now = Date.now()) {
  for (const [cell, list] of live) {
    while (list.length && now - list[0].t > LIVE_WINDOW) list.shift()
    if (!list.length) live.delete(cell)
  }
}
