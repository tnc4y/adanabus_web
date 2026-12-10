// "Nasıl giderim?": journeys from A to B with up to two transfers, on live predictions.
//
// Algorithm: RAPTOR (Delling, Pajor, Werneck — "Round-Based Public Transit Routing"),
// which works in rounds: round k finds the earliest arrival at every stop using k buses.
// Our "timetable" is not the printed one but predicted trips (fleet.ts → predictedTrips):
//   - buses already on the way, with our learnt travel times to every stop ahead,
//   - buses standing at a first stop or finishing the other direction,
//   - timetable departures no bus has been seen for yet,
// each with an uncertainty that grows along the route. That uncertainty is what tells
// "will I make the transfer": the spare time divided by the combined uncertainty of the
// arriving and the departing bus gives the chance of making it (normal distribution).

import { distance, slice } from '../src/lib/geo.ts'
import type { BusLeg, Catch, Itinerary, PlanPoint, PlanResult, WalkLeg } from '../src/lib/types.ts'
import { predictedTrips, type PredictedTrip } from './fleet.ts'
import { allGeometries, stopsNear, type Geometry } from './network.ts'
import { normalCdf } from './util.ts'

const WALK_SPEED = 1.2 // m/s
const DETOUR = 1.3 // streets are longer than the straight line
const ACCESS = 900 // m: furthest walk to the first / from the last stop
const TRANSFER = 350 // m: furthest walk between two stops when changing
const BOARD_BUFFER = 30 // s: be at the stop a little before the bus
const TRANSFER_EXTRA = 30 // s: finding the other stop, crossing
const MAX_RIDES = 3
const HORIZON = 150 // min of predicted trips

export const walkSeconds = (m: number) => (m * DETOUR) / WALK_SPEED

type Line = { geo: Geometry; trips: PredictedTrip[] }
type Label =
  | { t: number; kind: 'access'; meters: number }
  | { t: number; kind: 'ride'; line: number; trip: number; boardIdx: number; alightIdx: number }
  | { t: number; kind: 'walk'; from: string; meters: number }

let snapshot: { at: number; lines: Line[]; byStop: Map<string, { line: number; idx: number }[]> } | null = null

function network(now: number) {
  if (snapshot && now - snapshot.at < 15_000) return snapshot
  const lines: Line[] = []
  for (const geo of allGeometries()) {
    if (geo.stops.length < 2) continue
    const trips = predictedTrips(geo, now, HORIZON)
    if (trips.length) lines.push({ geo, trips })
  }
  const byStop = new Map<string, { line: number; idx: number }[]>()
  lines.forEach((l, li) =>
    l.geo.stops.forEach((s, idx) => {
      const list = byStop.get(s.id) ?? []
      list.push({ line: li, idx })
      byStop.set(s.id, list)
    }),
  )
  snapshot = { at: now, lines, byStop }
  return snapshot
}

function verdict(p: number): Catch['verdict'] {
  return p >= 0.85 ? 'easy' : p >= 0.6 ? 'likely' : p >= 0.35 ? 'risky' : 'unlikely'
}

function search(from: PlanPoint, to: PlanPoint, now: number, banned: Set<string>) {
  const net = network(now)
  const { lines, byStop } = net
  const stopPos = new Map<string, { lat: number; lng: number; name: string }>()
  for (const l of lines) for (const s of l.geo.stops) stopPos.set(s.id, s)

  const best = new Map<string, number>()
  const labels: Map<string, Label>[] = [new Map()]
  let marked = new Set<string>()
  for (const { stop, d } of stopsNear(from, ACCESS)) {
    if (!byStop.has(stop.id)) continue
    const t = now + walkSeconds(d) * 1000
    labels[0].set(stop.id, { t, kind: 'access', meters: d })
    best.set(stop.id, t)
    marked.add(stop.id)
  }
  const egress = new Map<string, number>()
  for (const { stop, d } of stopsNear(to, ACCESS)) egress.set(stop.id, d)
  let bestTarget = Infinity

  const neighbours = new Map<string, { id: string; d: number }[]>()
  const near = (id: string) => {
    let list = neighbours.get(id)
    if (!list) {
      const p = stopPos.get(id)
      list = p ? stopsNear(p, TRANSFER).filter((x) => x.stop.id !== id && byStop.has(x.stop.id)).map((x) => ({ id: x.stop.id, d: x.d })) : []
      neighbours.set(id, list)
    }
    return list
  }

  for (let k = 1; k <= MAX_RIDES && marked.size; k++) {
    const prev = labels[k - 1]
    const cur = new Map<string, Label>()
    labels.push(cur)
    // Lines to scan, each from the first marked stop on it.
    const queue = new Map<number, number>()
    for (const sid of marked) {
      for (const { line, idx } of byStop.get(sid) ?? []) {
        if (banned.has(lines[line].geo.route)) continue
        const q = queue.get(line)
        if (q === undefined || idx < q) queue.set(line, idx)
      }
    }
    const next = new Set<string>()
    for (const [li, start] of queue) {
      const { geo, trips } = lines[li]
      const stops = geo.stops
      let trip = -1
      let boardIdx = -1
      for (let i = start; i < stops.length; i++) {
        const sid = stops[i].id
        if (trip >= 0) {
          const arr = trips[trip].times[i]
          if (arr !== null && arr < Math.min(best.get(sid) ?? Infinity, bestTarget)) {
            cur.set(sid, { t: arr, kind: 'ride', line: li, trip, boardIdx, alightIdx: i })
            best.set(sid, arr)
            next.add(sid)
            const e = egress.get(sid)
            if (e !== undefined) bestTarget = Math.min(bestTarget, arr + walkSeconds(e) * 1000)
          }
        }
        const pl = prev.get(sid)
        if (pl && i < stops.length - 1) {
          const ready = pl.t + BOARD_BUFFER * 1000
          const curDep = trip >= 0 ? trips[trip].times[i] : null
          if (trip < 0 || curDep === null || ready <= curDep) {
            let bt = -1
            let btTime = Infinity
            for (let j = 0; j < trips.length; j++) {
              const x = trips[j].times[i]
              if (x !== null && x >= ready && x < btTime) {
                btTime = x
                bt = j
              }
            }
            if (bt >= 0 && (trip < 0 || curDep === null || btTime < curDep)) {
              trip = bt
              boardIdx = i
            }
          }
        }
      }
    }
    // Walking transfers, only straight after a ride.
    for (const sid of [...next]) {
      const l = cur.get(sid)
      if (!l || l.kind !== 'ride') continue
      for (const n of near(sid)) {
        const t = l.t + (walkSeconds(n.d) + TRANSFER_EXTRA) * 1000
        if (t < Math.min(best.get(n.id) ?? Infinity, bestTarget)) {
          cur.set(n.id, { t, kind: 'walk', from: sid, meters: n.d })
          best.set(n.id, t)
          next.add(n.id)
        }
      }
    }
    marked = next
  }
  return { labels, egress, lines, stopPos }
}

type Search = ReturnType<typeof search>

function build(s: Search, k: number, sid: string, from: PlanPoint, to: PlanPoint, now: number): Itinerary | null {
  const { labels, egress, lines, stopPos } = s
  type Raw = { kind: 'access'; stop: string; meters: number } | { kind: 'walk'; from: string; to: string; meters: number } | { kind: 'ride'; line: number; trip: number; boardIdx: number; alightIdx: number }
  const raw: Raw[] = []
  let cur = sid
  let round = k
  for (let guard = 0; guard < 24; guard++) {
    const l = labels[round]?.get(cur)
    if (!l) return null
    if (l.kind === 'access') {
      raw.unshift({ kind: 'access', stop: cur, meters: l.meters })
      break
    }
    if (l.kind === 'walk') {
      raw.unshift({ kind: 'walk', from: l.from, to: cur, meters: l.meters })
      cur = l.from
      continue
    }
    raw.unshift({ kind: 'ride', line: l.line, trip: l.trip, boardIdx: l.boardIdx, alightIdx: l.alightIdx })
    cur = lines[l.line].geo.stops[l.boardIdx].id
    round--
  }
  if (raw[0]?.kind !== 'access') return null

  const point = (id: string): PlanPoint & { id: string } => {
    const p = stopPos.get(id)!
    return { id, lat: p.lat, lng: p.lng, name: p.name }
  }
  const legs: (WalkLeg | BusLeg)[] = []
  let clock = now
  let prevBus: { alight: number; sigma: number } | null = null
  for (const r of raw) {
    if (r.kind === 'access') {
      const end = clock + walkSeconds(r.meters) * 1000
      legs.push({ kind: 'walk', from, to: point(r.stop), meters: Math.round(r.meters), start: clock, end })
      clock = end
    } else if (r.kind === 'walk') {
      const end = clock + (walkSeconds(r.meters) + TRANSFER_EXTRA) * 1000
      legs.push({ kind: 'walk', from: point(r.from), to: point(r.to), meters: Math.round(r.meters), start: clock, end })
      clock = end
    } else {
      const { geo, trips } = lines[r.line]
      const trip = trips[r.trip]
      const board = trip.times[r.boardIdx]!
      const alight = trip.times[r.alightIdx]!
      const sigma = trip.sigma[r.boardIdx]
      // Making it: spare time over the combined uncertainty (the walk is ours to control).
      const slack = (board - clock) / 1000
      const spread = Math.sqrt(sigma ** 2 + (prevBus ? prevBus.sigma ** 2 : 0)) + 15
      const probability = normalCdf(slack / spread)
      let nextAt: number | null = null
      for (const t of trips) {
        const x = t.times[r.boardIdx]
        if (x !== null && x > board + 30_000 && (nextAt === null || x < nextAt)) nextAt = x
      }
      const stopsFrom = geo.stops[r.boardIdx]
      const stopsTo = geo.stops[r.alightIdx]
      legs.push({
        kind: 'bus',
        route: geo.route,
        dir: geo.dir,
        headSign: geo.headSign,
        from: point(stopsFrom.id),
        to: point(stopsTo.id),
        board,
        alight,
        sigma,
        stops: r.alightIdx - r.boardIdx,
        source: trip.source,
        vehicleId: trip.vehicleId,
        plate: trip.plate,
        shape: slice(geo.line, stopsFrom.along, stopsTo.along).map((p) => [Number(p.lng.toFixed(5)), Number(p.lat.toFixed(5))] as [number, number]),
        catch: { slack: Math.round(slack), probability: Math.round(probability * 100) / 100, verdict: verdict(probability), nextAt },
      })
      prevBus = { alight, sigma: trip.sigma[r.alightIdx] }
      clock = alight
    }
  }
  const last = legs.at(-1)!
  const lastStop = last.kind === 'bus' ? last.to : last.to
  const e = egress.get((lastStop as { id?: string }).id ?? '') ?? distance(lastStop, to)
  const end = clock + walkSeconds(e) * 1000
  legs.push({ kind: 'walk', from: lastStop, to, meters: Math.round(e), start: clock, end })

  // Drop walks too short to mention (already standing at the stop).
  const cleaned = legs.filter((l) => l.kind === 'bus' || l.meters >= 25)
  const buses = cleaned.filter((l): l is BusLeg => l.kind === 'bus')
  if (!buses.length) return null
  const firstBus = buses[0]
  const walkBefore = (firstBus.board - now) / 1000 - firstBus.catch.slack
  const leaveBy = firstBus.board - (walkBefore + 60 + firstBus.sigma) * 1000
  return {
    start: now,
    end,
    legs: cleaned,
    transfers: buses.length - 1,
    walkMeters: Math.round(cleaned.reduce((a, l) => a + (l.kind === 'walk' ? l.meters : 0), 0)),
    leaveBy: leaveBy > now + 60_000 ? leaveBy : null,
  }
}

const signature = (it: Itinerary) =>
  it.legs
    .filter((l): l is BusLeg => l.kind === 'bus')
    .map((l) => `${l.route}/${l.dir}`)
    .join('>')

export function plan(from: PlanPoint, to: PlanPoint, now = Date.now()): PlanResult {
  const direct = distance(from, to)
  const options: Itinerary[] = []
  const seen = new Set<string>()
  const banned = new Set<string>()
  if (stopsNear(from, ACCESS).length === 0) {
    return { from, to, options: [], generatedAt: now, note: 'Başlangıç noktasının 900 m yakınında durak yok.' }
  }
  if (stopsNear(to, ACCESS).length === 0) {
    return { from, to, options: [], generatedAt: now, note: 'Varış noktasının 900 m yakınında durak yok.' }
  }

  // A few passes: each later pass leaves out the lines of the best journey so far, so
  // the alternatives are really different.
  for (let pass = 0; pass < 3; pass++) {
    const s = search(from, to, now, banned)
    const found: Itinerary[] = []
    for (let k = 1; k < s.labels.length; k++) {
      for (const sid of s.labels[k].keys()) {
        if (!s.egress.has(sid)) continue
        const it = build(s, k, sid, from, to, now)
        if (it) found.push(it)
      }
    }
    found.sort((a, b) => a.end + a.transfers * 180_000 - (b.end + b.transfers * 180_000))
    let firstNew: Itinerary | null = null
    for (const it of found) {
      const sig = signature(it)
      if (seen.has(sig)) continue
      seen.add(sig)
      options.push(it)
      firstNew ??= it
      if (options.length >= 8) break
    }
    if (!firstNew) break
    for (const l of firstNew.legs) if (l.kind === 'bus') banned.add(l.route)
  }

  // Walking all the way, when it is short (or when no bus goes, and it is still walkable).
  if (direct <= 1500 || (options.length === 0 && direct <= 4000)) {
    options.push({
      start: now,
      end: now + walkSeconds(direct) * 1000,
      legs: [{ kind: 'walk', from, to, meters: Math.round(direct), start: now, end: now + walkSeconds(direct) * 1000 }],
      transfers: 0,
      walkMeters: Math.round(direct),
      leaveBy: null,
    })
  }

  // Keep the useful ones: drop a journey that is both later and has more changes than another.
  const score = (it: Itinerary) => it.end + it.transfers * 180_000 + it.walkMeters * 300
  options.sort((a, b) => score(a) - score(b))
  const kept = options.filter((a) => !options.some((b) => b !== a && b.end <= a.end - 60_000 && b.transfers <= a.transfers && b.walkMeters <= a.walkMeters + 200))
  return {
    from,
    to,
    options: kept.slice(0, 5),
    generatedAt: now,
    note: kept.some((it) => it.legs.some((l) => l.kind === 'bus'))
      ? undefined
      : kept.length
        ? 'Önümüzdeki 2,5 saatte bu yolda otobüs yok; yürüyerek gitmek mümkün.'
        : 'Önümüzdeki 2,5 saatte bu iki nokta arasında otobüsle bir yol bulunamadı.',
  }
}
