// The fleet: what every bus is doing, beyond its position.
//
// A "run" is one bus as seen on one line+direction. Kentkart lists a bus under the line
// it serves, and at a terminus the same bus can be listed under both directions for a
// while (just arrived on one, about to leave on the other), so runs are kept apart and
// the most telling one stands for the bus.
//
// From the sequence of positions of a run we tell:
//  - terminal  standing at the first stop (layover / waiting for its departure time)
//  - service   left the first stop: a trip has started. The departure time is matched to
//              the timetable slot it covers, so we know how late it left.
//  - stop passages: when the position moves past a stop, the passing time is interpolated
//              between the two fixes. Two consecutive passages = one measured travel time
//              between those stops (eta.ts learns from these).
//  - jam / stuck  crawling or standing for minutes away from a stop
//  - arrived  reached the last stop: the trip is stored (duration, lateness)
//  - offRoute / leaving  off the route shape; moving away or parked = going to the garage,
//              changing lines or out of service. People should not wait for it.
//  - lost     dropped out of the feed mid-route (shown greyed for 15 minutes)

import { distance, type LatLng } from '../src/lib/geo.ts'
import type { CityVehicle, Departure, LineStats, Phase, Vehicle } from '../src/lib/types.ts'
import { atClock, scheduleDay, trClock } from './clock.ts'
import { noteRecent, tripProfile, vehicleEtas } from './eta.ts'
import { partnerOf, type Geometry } from './network.ts'
import { store } from './store.ts'
import { track, type Fix, type TrackOutput } from './tracker.ts'
import { observe, observeStanding } from './traffic.ts'
import type { KkBus } from './upstream.ts'
import { flag, median, num } from './util.ts'

const FRESH = 120_000 // a sighting this recent means "the bus is there"
const GHOST_FOR = 15 * 60_000
const FORGET = 45 * 60_000
const DAY = 86_400_000

type Zone = 'start' | 'mid' | 'end' | 'off'

type TripState = {
  startedAt: number | null
  scheduled: string | null
  delayMin: number | null
  /** The last stop passed on this trip and when. */
  last: { idx: number; t: number } | null
  recorded: boolean
}

type Run = {
  id: string
  key: string
  plate: string
  lat: number
  lng: number
  firstSeen: number
  seenAt: number
  zone: Zone
  lastStartAt: number | null
  phase: Phase
  phaseSince: number
  note: string | null
  terminalSince: number | null
  arrivedAt: number | null
  offSince: number | null
  offTrail: { t: number; offset: number; lat: number; lng: number }[]
  trip: TripState | null
  lostSince: number | null
  lastStanding: number
  lastPark: number
  vehicle: Vehicle | null
}

const runs = new Map<string, Run>()
const byBus = new Map<string, Set<string>>()
const polledAt = new Map<string, number>()
/** Timetable slots already matched to a departure: line|date → "HH:MM". */
const taken = new Map<string, Set<string>>()

export const lastPolled = (key: string) => polledAt.get(key) ?? 0

function zoneOf(geo: Geometry, kin: TrackOutput): Zone {
  if (kin.along === null) return 'off'
  const first = geo.stops[0]?.along ?? 0
  const last = geo.stops.at(-1)?.along ?? geo.line.length
  const middle = (first + last) / 2
  if (kin.along <= Math.min(first + 120, middle)) return 'start'
  if (kin.along >= Math.max(last - 80, middle)) return 'end'
  return 'mid'
}

// ── Ingest ───────────────────────────────────────────────────────────────────

/** Takes one answer of the live feed for a line and updates every bus in it. */
export function ingest(geo: Geometry, list: KkBus[], now = Date.now()) {
  for (const bus of list) {
    const lat = num(bus.lat)
    const lng = num(bus.lng)
    if (lat === null || lng === null || !bus.busId) continue
    const kin = track({ id: bus.busId, route: geo.route, dir: geo.dir, lat, lng, gpsHeading: num(bus.bearing) }, geo.line, geo.stops, now)
    const key = `${bus.busId}|${geo.key}`
    let run = runs.get(key)
    if (!run) {
      run = {
        id: bus.busId,
        key: geo.key,
        plate: '',
        lat,
        lng,
        firstSeen: now,
        seenAt: now,
        zone: 'mid',
        lastStartAt: null,
        phase: 'service',
        phaseSince: now,
        note: null,
        terminalSince: null,
        arrivedAt: null,
        offSince: null,
        offTrail: [],
        trip: null,
        lostSince: null,
        lastStanding: 0,
        lastPark: 0,
        vehicle: null,
      }
      runs.set(key, run)
      const set = byBus.get(bus.busId) ?? new Set()
      set.add(key)
      byBus.set(bus.busId, set)
    }
    const isNew = run.firstSeen === now
    run.seenAt = now
    run.lostSince = null
    run.plate = (bus.plateNumber ?? bus.plate ?? '').trim()
    run.lat = lat
    run.lng = lng
    lifecycle(run, geo, kin, now, isNew)
    run.vehicle = toVehicle(run, geo, kin, bus, now)
  }
  polledAt.set(geo.key, now)

  // Buses of this line that are missing from this answer.
  for (const run of runs.values()) {
    if (run.key !== geo.key || run.seenAt === now || run.lostSince !== null) continue
    if (run.zone !== 'mid' || run.phase === 'leaving' || now - run.seenAt > GHOST_FOR) continue
    if (seenElsewhere(run)) continue
    run.lostSince = run.seenAt
  }
}

function seenElsewhere(run: Run): boolean {
  for (const k of byBus.get(run.id) ?? []) {
    const other = runs.get(k)
    if (other && other !== run && other.seenAt > run.seenAt) return true
  }
  return false
}

function lifecycle(run: Run, geo: Geometry, kin: TrackOutput, now: number, isNew: boolean) {
  const prevZone = isNew ? null : run.zone
  const zone = zoneOf(geo, kin)
  const still = kin.fixAge
  const moving = still < 40 && (kin.speedKmh ?? 10) >= 5

  // Off the route: remember how far, to see whether it is drifting away.
  if (zone === 'off') {
    run.offSince ??= now
    if (kin.fixAge === 0 || run.offTrail.length === 0) {
      run.offTrail.push({ t: now, offset: kin.offset ?? 0, lat: run.lat, lng: run.lng })
      if (run.offTrail.length > 10) run.offTrail.shift()
    }
    if (still >= 600 && now - run.lastPark > 30 * 60_000) {
      run.lastPark = now
      store.addPark({ bus: run.id, lat: run.lat, lng: run.lng, t: now })
    }
  } else {
    run.offSince = null
    run.offTrail = []
  }

  if (zone === 'start') {
    // A finished trip (loop lines come back to where they started) makes room for the next.
    if (run.trip?.recorded || (run.trip?.last && run.trip.last.idx > 2)) run.trip = null
    run.terminalSince ??= now
    run.lastStartAt = now
  }

  if (kin.fix && zone !== 'off') passages(run, geo, kin.fix, zone)

  if (zone === 'mid') {
    if (prevZone === 'start' || run.trip === null) startTrip(run, geo, now, prevZone === 'start')
    run.terminalSince = null
    run.arrivedAt = null
  }
  if (zone === 'end') {
    run.arrivedAt ??= now
    if (run.trip && !run.trip.recorded) finishTrip(run, geo, now)
  }
  run.zone = zone

  // ── Phase ──
  let phase: Phase
  let note: string | null = null
  let since = now
  const along = kin.along
  if (zone === 'off') {
    const offset = kin.offset ?? 0
    const trail = run.offTrail
    const drifting = trail.length >= 3 && trail.at(-1)!.offset - trail[0].offset > 150
    const offFor = now - (run.offSince ?? now)
    const garage = nearestGarage(run, now)
    since = run.offSince ?? now
    if (garage && garage.d < 350) {
      phase = 'leaving'
      note = 'Garajda ya da park alanında'
    } else if (offset > 700 || drifting || offFor > 10 * 60_000) {
      phase = 'leaving'
      note = garage?.closing
        ? 'Güzergâhtan ayrıldı, garaja doğru gidiyor'
        : offFor > 10 * 60_000 && still > 300
          ? 'Güzergâh dışında duruyor; seferde değil gibi görünüyor'
          : 'Güzergâhtan ayrıldı; bu sefere devam etmeyebilir'
    } else {
      phase = 'offRoute'
      note = `Güzergâhın ${Math.round(offset / 10) * 10} m dışında`
    }
  } else if (zone === 'start') {
    phase = moving && still < 30 ? 'service' : 'terminal'
    since = phase === 'terminal' ? (run.terminalSince ?? now) : now
  } else if (zone === 'end') {
    phase = 'arrived'
    since = run.arrivedAt ?? now
  } else {
    const nearStop = along !== null && geo.stops.some((s) => Math.abs(s.along - along) < 45)
    const crawl = kin.progress && kin.progress.seconds >= 150 ? (kin.progress.meters / kin.progress.seconds) * 3.6 : null
    if (still >= 600) {
      phase = 'stuck'
      note = `Konumu ${Math.round(still / 60)} dk'dır değişmiyor (arıza, mola ya da sinyal sorunu olabilir)`
      since = now - still * 1000
    } else if (still >= 90 && !nearStop) {
      phase = 'stuck'
      note = 'Trafikte bekliyor'
      since = now - still * 1000
    } else if (still >= 180 && nearStop) {
      phase = 'stuck'
      note = 'Durakta uzun süredir bekliyor'
      since = now - still * 1000
    } else if (crawl !== null && crawl < 6) {
      phase = 'jam'
      note = `Yoğun trafik: son ${Math.round(kin.progress!.seconds / 60)} dk'da ${Math.round(kin.progress!.meters)} m ilerledi`
    } else phase = 'service'

    // A bus standing or crawling away from stops is a traffic measurement too.
    if ((phase === 'stuck' || phase === 'jam') && !nearStop && still < 600 && along !== null && now - run.lastStanding > 60_000) {
      run.lastStanding = now
      observeStanding(geo, along, now, phase === 'stuck' ? 1 : (crawl ?? 3))
    }
  }
  if (phase !== run.phase) run.phaseSince = since
  else if (phase === 'stuck' || phase === 'terminal' || phase === 'arrived') run.phaseSince = Math.min(run.phaseSince, since)
  run.phase = phase
  run.note = note
}

/** Stops passed between two fixes, with interpolated passing times. */
function passages(run: Run, geo: Geometry, fix: Fix, zone: Zone) {
  const { a0, a1, t0, t1 } = fix
  if (a1 <= a0 || t1 - t0 > 150_000) return
  let passed = 0
  for (let i = 0; i < geo.stops.length; i++) {
    const s = geo.stops[i].along
    if (s <= a0 || s > a1) continue
    passed++
    const tp = t0 + ((s - a0) / (a1 - a0)) * (t1 - t0)
    const trip = (run.trip ??= { startedAt: null, scheduled: null, delayMin: null, last: null, recorded: false })
    if (trip.last && i === trip.last.idx + 1) {
      const secs = (tp - trip.last.t) / 1000
      if (secs >= 4 && secs <= 1800) {
        store.addSegment({ route: geo.route, dir: geo.dir, seg: i - 1, t: tp, secs, bus: run.id })
        noteRecent(geo.key, i - 1, tp, secs)
      }
    }
    trip.last = { idx: i, t: tp }
  }
  if (zone === 'mid') observe(geo, fix, passed)
}

function startTrip(run: Run, geo: Geometry, now: number, fromStart: boolean) {
  const trip = (run.trip ??= { startedAt: null, scheduled: null, delayMin: null, last: null, recorded: false })
  if (trip.startedAt !== null || !fromStart || run.lastStartAt === null || now - run.lastStartAt > 3 * 60_000) return
  // When it passed the first stop, if we saw it; else between its last sighting there and now.
  const startedAt = trip.last && trip.last.idx === 0 ? trip.last.t : (run.lastStartAt + now) / 2
  trip.startedAt = startedAt
  const m = matchSchedule(geo, startedAt)
  trip.scheduled = m.scheduled
  trip.delayMin = m.delayMin
  // Layover: from arriving here (end of the other direction, or first seen here) to leaving.
  const partner = partnerOf(geo)
  const partnerRun = partner ? runs.get(`${run.id}|${partner.key}`) : undefined
  const arrived = partnerRun?.arrivedAt && startedAt - partnerRun.arrivedAt < 3 * 3600_000 ? partnerRun.arrivedAt : run.terminalSince
  if (arrived && arrived < startedAt && arrived > run.firstSeen + 1000 && startedAt - arrived < 3 * 3600_000) {
    store.addLayover({ bus: run.id, route: geo.route, dir: geo.dir, stop: geo.stops[0]?.id ?? '', arrive: arrived, depart: startedAt })
    layoverCache.delete(geo.key)
  }
}

function finishTrip(run: Run, geo: Geometry, now: number) {
  const trip = run.trip!
  trip.recorded = true
  if (trip.startedAt === null) return
  const end = trip.last && trip.last.idx === geo.stops.length - 1 ? trip.last.t : now
  const dur = end - trip.startedAt
  if (dur < 3 * 60_000 || dur > 4 * 3600_000) return
  store.addTrip({ bus: run.id, plate: run.plate, route: geo.route, dir: geo.dir, start: trip.startedAt, end, scheduled: trip.scheduled, delay: trip.delayMin })
}

function matchSchedule(geo: Geometry, startedAt: number): { scheduled: string | null; delayMin: number | null } {
  const times = geo.schedule[scheduleDay(startedAt)]
  const tag = `${geo.key}|${trClock(startedAt).date}`
  const used = taken.get(tag) ?? new Set<string>()
  let best: string | null = null
  let bestScore = Infinity
  for (const hhmm of times) {
    if (used.has(hhmm)) continue
    const late = (startedAt - atClock(startedAt, hhmm)) / 60_000
    if (late < -6 || late > 30) continue
    const score = late < 0 ? -late * 2 : late
    if (score < bestScore) {
      bestScore = score
      best = hhmm
    }
  }
  if (!best) return { scheduled: null, delayMin: null }
  used.add(best)
  taken.set(tag, used)
  return { scheduled: best, delayMin: Math.round((startedAt - atClock(startedAt, best)) / 60_000) }
}

function toVehicle(run: Run, geo: Geometry, kin: TrackOutput, bus: KkBus, now: number): Vehicle {
  const along = kin.along
  let nextStopId: string | null = null
  if (along !== null) nextStopId = geo.stops.find((s) => s.along > along + 15)?.id ?? null
  else {
    const i = geo.stops.findIndex((s) => s.id === bus.stopId)
    nextStopId = i >= 0 ? (geo.stops[i + 1]?.id ?? null) : null
  }
  const onTheWay = run.phase === 'service' || run.phase === 'jam' || run.phase === 'stuck'
  return {
    id: run.id,
    plate: run.plate,
    route: geo.route,
    dir: geo.dir,
    headSign: bus.busLabel?.trim() || geo.headSign,
    lat: run.lat,
    lng: run.lng,
    along: along === null ? null : Math.round(along),
    offset: kin.offset,
    heading: kin.heading,
    headingSource: kin.headingSource,
    speedKmh: kin.speedKmh,
    speedSamples: kin.speedSamples,
    state: kin.state,
    lastStopId: bus.stopId ?? '',
    nextStopId,
    fixAge: kin.fixAge,
    accessible: flag(bus.disabledPerson),
    ac: flag(bus.ac),
    bike: flag(bus.bike),
    phase: run.phase,
    phaseSince: run.phaseSince,
    note: run.note,
    etas: onTheWay && along !== null ? vehicleEtas(geo, along, kin.speedKmh, kin.speedSamples, now, run.phase === 'stuck' ? 45 : 0) : [],
    trip: run.trip ? { departedAt: run.trip.startedAt, scheduled: run.trip.scheduled, delayMin: run.trip.delayMin } : null,
  }
}

// ── Garages, learnt from where buses park off their routes ───────────────────

let garageCache: { at: number; list: (LatLng & { buses: number })[] } | null = null

function garages(now: number) {
  if (garageCache && now - garageCache.at < 15 * 60_000) return garageCache.list
  const cells = new Map<string, { lat: number; lng: number; n: number; buses: Set<string> }>()
  for (const p of store.parks(now - 30 * DAY)) {
    const k = `${Math.round(p.lat / 0.003)}:${Math.round(p.lng / 0.003)}`
    const c = cells.get(k) ?? { lat: 0, lng: 0, n: 0, buses: new Set<string>() }
    c.lat += p.lat
    c.lng += p.lng
    c.n++
    c.buses.add(p.bus)
    cells.set(k, c)
  }
  const list = [...cells.values()].filter((c) => c.buses.size >= 3).map((c) => ({ lat: c.lat / c.n, lng: c.lng / c.n, buses: c.buses.size }))
  garageCache = { at: now, list }
  return list
}

function nearestGarage(run: Run, now: number): { d: number; closing: boolean } | null {
  let best: { d: number; g: LatLng } | null = null
  for (const g of garages(now)) {
    const d = distance(run, g)
    if (!best || d < best.d) best = { d, g }
  }
  if (!best || best.d > 3000) return null
  const first = run.offTrail[0]
  const closing = !!first && distance(first, best.g) - best.d > 150
  return { d: best.d, closing }
}

// ── Reading the fleet ────────────────────────────────────────────────────────

const ON_THE_WAY: Phase[] = ['service', 'jam', 'stuck']

/** The buses Kentkart listed on this line in its last answer, and the ones that vanished. */
export function lineVehicles(key: string, now = Date.now()): { vehicles: Vehicle[]; ghosts: Vehicle[] } {
  const at = polledAt.get(key) ?? 0
  const vehicles: Vehicle[] = []
  const ghosts: Vehicle[] = []
  for (const run of runs.values()) {
    if (run.key !== key || !run.vehicle) continue
    if (run.seenAt === at) vehicles.push(run.vehicle)
    else if (run.lostSince !== null && now - run.lostSince < GHOST_FOR && !seenElsewhere(run)) {
      ghosts.push({ ...run.vehicle, phase: 'lost', phaseSince: run.lostSince, note: 'Canlı yayından düştü', etas: [], lostSince: run.lostSince })
    }
  }
  vehicles.sort((a, b) => (b.along ?? -1) - (a.along ?? -1))
  return { vehicles, ghosts }
}

const PRIORITY: Record<Zone, number> = { mid: 3, start: 2, off: 1, end: 0 }

/** The run that best describes what a bus is doing now. */
function current(id: string, now: number): Run | null {
  let best: Run | null = null
  for (const k of byBus.get(id) ?? []) {
    const r = runs.get(k)
    if (!r || now - r.seenAt > FRESH) continue
    if (!best || PRIORITY[r.zone] > PRIORITY[best.zone] || (PRIORITY[r.zone] === PRIORITY[best.zone] && r.seenAt > best.seenAt)) best = r
  }
  return best
}

export function busStatus(id: string, now = Date.now()): { phase: Phase; note: string | null; phaseSince: number; route: string } | null {
  const r = current(id, now)
  if (!r) return null
  return { phase: r.phase, note: r.note, phaseSince: r.phaseSince, route: r.key.split('|')[0] }
}

/** One entry per bus in the city, for the overview map. */
export function cityVehicles(now = Date.now()): CityVehicle[] {
  const out: CityVehicle[] = []
  for (const id of byBus.keys()) {
    const r = current(id, now)
    const v = r?.vehicle
    if (!v || v.state === 'stale') continue
    out.push({ id: v.id, plate: v.plate, route: v.route, dir: v.dir, headSign: v.headSign, lat: v.lat, lng: v.lng, heading: v.heading, speedKmh: v.speedKmh, state: v.state, phase: v.phase })
  }
  return out
}

export function activeOn(key: string, now = Date.now()): number {
  let n = 0
  for (const r of runs.values()) if (r.key === key && now - r.seenAt < FRESH && r.phase !== 'leaving') n++
  return n
}

// ── Departures from the first stop ───────────────────────────────────────────

const layoverCache = new Map<string, { at: number; minutes: number; samples: number }>()

/** Typical stand at this line's first stop, learnt; 4 minutes until we know. */
export function typicalLayover(geo: Geometry, now = Date.now()): { minutes: number; samples: number } {
  const hit = layoverCache.get(geo.key)
  if (hit && now - hit.at < 10 * 60_000) return hit
  const rows = store.layovers(geo.route, geo.dir, now - 30 * DAY)
  const m = median(rows.map((r) => (r.depart - r.arrive) / 60_000).filter((x) => x >= 0.5 && x <= 90))
  const value = { at: now, minutes: m === null ? 4 : Math.min(20, Math.max(2, m)), samples: rows.length }
  layoverCache.set(geo.key, value)
  return value
}

/**
 * Who leaves the first stop next. Buses already standing there go first; then buses
 * finishing the other direction (they turn round here after a typical layover); each is
 * matched to the next timetable slot it can make. Slots with no bus in sight stay as
 * "timetable only".
 */
export function departures(geo: Geometry, now = Date.now(), horizonMin = 180): Departure[] {
  type Candidate = { readyAt: number; source: 'terminal' | 'incoming'; run: Run; arrivesIn: number | null; waitingSince: number | null }
  const candidates: Candidate[] = []
  const counted = new Set<string>()
  for (const run of runs.values()) {
    if (run.key !== geo.key || now - run.seenAt > FRESH) continue
    // Any bus already on this direction is not coming round from the other one.
    counted.add(run.id)
    if (run.phase === 'terminal') candidates.push({ readyAt: now, source: 'terminal', run, arrivesIn: null, waitingSince: run.phaseSince })
  }
  const partner = partnerOf(geo)
  if (partner) {
    const layover = typicalLayover(geo, now).minutes
    for (const run of runs.values()) {
      if (run.key !== partner.key || now - run.seenAt > FRESH || counted.has(run.id)) continue
      if (run.phase === 'arrived') {
        candidates.push({ readyAt: now, source: 'terminal', run, arrivesIn: null, waitingSince: run.arrivedAt })
      } else if (ON_THE_WAY.includes(run.phase) && run.vehicle?.etas.length) {
        const toEnd = run.vehicle.etas.at(-1)![1]
        candidates.push({ readyAt: now + (toEnd + layover * 60) * 1000, source: 'incoming', run, arrivesIn: toEnd, waitingSince: null })
      }
    }
  }
  candidates.sort((a, b) => a.readyAt - b.readyAt)

  const used = taken.get(`${geo.key}|${trClock(now).date}`) ?? new Set<string>()
  const slots = geo.schedule[scheduleDay(now)]
    .filter((hhmm) => !used.has(hhmm))
    .map((hhmm) => ({ hhmm, at: atClock(now, hhmm) }))
    .filter((s) => s.at >= now - 20 * 60_000 && s.at <= now + horizonMin * 60_000)

  const out: Departure[] = []
  let ci = 0
  const fromCandidate = (c: Candidate, at: number, slot: { hhmm: string; at: number } | null): Departure => ({
    at,
    scheduled: slot?.hhmm ?? null,
    source: c.source,
    vehicleId: c.run.id,
    plate: c.run.plate || null,
    arrivesIn: c.arrivesIn,
    waitingSince: c.waitingSince,
    delayMin: slot ? Math.max(0, Math.round((at - slot.at) / 60_000)) : null,
  })
  for (const slot of slots) {
    const c = candidates[ci]
    if (c && c.readyAt <= slot.at + 25 * 60_000) {
      ci++
      out.push(fromCandidate(c, Math.max(slot.at, c.readyAt, now), slot))
    } else if (slot.at >= now - 5 * 60_000) {
      out.push({ at: Math.max(slot.at, now), scheduled: slot.hhmm, source: 'schedule', vehicleId: null, plate: null, arrivesIn: null, waitingSince: null, delayMin: null })
    }
  }
  // Buses with no timetable slot left (extra trips, or lines without a timetable). Once the
  // day's last departure is long gone, a bus finishing its trip is heading for the garage.
  const day = geo.schedule[scheduleDay(now)]
  const serviceOver = day.length > 0 && day.every((hhmm) => atClock(now, hhmm) < now - 20 * 60_000)
  for (; ci < candidates.length && !serviceOver; ci++) {
    const c = candidates[ci]
    if (c.readyAt <= now + horizonMin * 60_000) out.push(fromCandidate(c, Math.max(c.readyAt, now), null))
  }
  return out.sort((a, b) => a.at - b.at)
}

// ── Predicted trips: every bus that will pass each stop, with times ──────────

export type PredictedTrip = {
  source: 'live' | Departure['source']
  vehicleId: string | null
  plate: string | null
  /** ms epoch at each stop index (null: already passed). */
  times: (number | null)[]
  /** Uncertainty at each stop, seconds. */
  sigma: number[]
  departAt: number | null
  scheduled: string | null
}

const profileCache = new Map<string, { at: number; value: ReturnType<typeof tripProfile> }>()

export function profileAt(geo: Geometry, departAt: number, now = Date.now()) {
  const k = `${geo.key}|${Math.floor(departAt / (15 * 60_000))}`
  const hit = profileCache.get(k)
  if (hit && now - hit.at < 2 * 60_000) return hit.value
  const value = tripProfile(geo, departAt, now)
  profileCache.set(k, { at: now, value })
  return value
}

export function predictedTrips(geo: Geometry, now = Date.now(), horizonMin = 180): PredictedTrip[] {
  const n = geo.stops.length
  const out: PredictedTrip[] = []
  for (const run of runs.values()) {
    const v = run.vehicle
    if (run.key !== geo.key || !v || now - run.seenAt > FRESH || !ON_THE_WAY.includes(run.phase) || !v.etas.length) continue
    const times: (number | null)[] = new Array(n).fill(null)
    const sigma: number[] = new Array(n).fill(0)
    // The ETAs were computed when the bus was last seen.
    const age = now - run.seenAt
    for (const [i, s, sg] of v.etas) {
      times[i] = run.seenAt + s * 1000
      sigma[i] = sg + Math.round(age / 1000)
    }
    out.push({ source: 'live', vehicleId: run.id, plate: run.plate || null, times, sigma, departAt: v.trip?.departedAt ?? null, scheduled: v.trip?.scheduled ?? null })
  }
  for (const d of departures(geo, now, horizonMin)) {
    const prof = profileAt(geo, d.at, now)
    const base = d.source === 'terminal' ? 90 : d.source === 'incoming' ? 150 + (d.arrivesIn ?? 0) * 0.15 : 240
    out.push({
      source: d.source,
      vehicleId: d.vehicleId,
      plate: d.plate,
      times: prof.secs.map((s) => d.at + s * 1000),
      sigma: prof.sigma.map((s) => Math.round(Math.sqrt(base * base + s * s))),
      departAt: d.at,
      scheduled: d.scheduled,
    })
  }
  return out
}

// ── What we have learnt about a line ─────────────────────────────────────────

export function lineStats(geo: Geometry, now = Date.now()): LineStats {
  const trips = store.trips(geo.route, geo.dir, now - 30 * DAY)
  const c = trClock(now)
  const similar = trips.filter((t) => t.day === c.dayType && Math.abs(t.hour - c.hour) <= 1)
  const pool = similar.length >= 3 ? similar : trips
  const delays = trips.map((t) => t.delay).filter((d): d is number => d !== null)
  const stats = store.segmentStats(geo.route, geo.dir)
  let observations = 0
  for (const s of stats.values()) observations += s[0]
  const layover = typicalLayover(geo, now)
  const tripMedian = median(pool.map((t) => (t.end - t.start) / 60_000))
  const delayMedian = median(delays)
  return {
    tripMinutes: tripMedian === null ? null : Math.round(tripMedian),
    tripSamples: pool.length,
    delayMinutes: delayMedian === null ? null : Math.round(delayMedian),
    layoverMinutes: layover.samples ? Math.round(layover.minutes) : null,
    todayTrips: trips.filter((t) => t.start >= c.midnight).length,
    observations: Math.round(observations),
  }
}

export function sweepFleet(now = Date.now()) {
  for (const [k, r] of runs) {
    if (now - r.seenAt <= FORGET) continue
    runs.delete(k)
    const set = byBus.get(r.id)
    set?.delete(k)
    if (set && set.size === 0) byBus.delete(r.id)
  }
  const today = trClock(now).date
  for (const k of taken.keys()) if (!k.endsWith(today)) taken.delete(k)
}
