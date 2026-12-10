// Vehicle tracker: turns a stream of bare GPS positions (no speed, sometimes no heading)
// into speed, heading and a state for every bus.
//
// How the speed is found, step by step:
//  1. Every position is projected onto the route shape (map matching), giving `along`:
//     metres travelled along the route. Distance between two fixes is then the distance
//     driven along the street, not the straight line, so bends and loops do not shorten it.
//  2. Only a *changed* position is a new fix. The upstream repeats the last fix between
//     GPS reports, so the time between two distinct fixes is the real interval.
//  3. Instant speed = Δalong / Δt. Fixes that imply more than 90 km/h (a GPS jump),
//     or a big jump backwards (a new trip), are not used for speed.
//  4. The instant speeds are smoothed with a time-aware EMA (τ = 45 s), so one late fix
//     does not make the bus look like it raced or stopped.
//  5. When the position has not changed for a while, the speed decays to 0: the bus is
//     standing (at a stop, at lights, at the terminal).

import { bearing, distance, type LatLng, type Polyline, project } from '../src/lib/geo.ts'
import type { Direction, LineStop, VehicleState } from '../src/lib/types.ts'

const MAX_SPEED = 25 // m/s ≈ 90 km/h: anything faster between two fixes is a GPS jump
const TAU = 45 // s, EMA time constant
const SAME_POSITION = 4 // m: closer than this counts as the same fix
const STANDING_AFTER = 50 // s without a new fix: speed starts to decay
const STALE_AFTER = 6 * 60 // s without a new fix: probably parked / out of service
const OFF_ROUTE = 120 // m from the shape: not on this route right now
const FORGET_AFTER = 20 * 60 * 1000 // ms unseen: drop the track

type Track = {
  key: string
  pos: LatLng
  along: number | null
  /** When the position last changed (ms). */
  changedAt: number
  seenAt: number
  /** Smoothed speed, m/s. */
  speed: number | null
  samples: number
  /** Heading from the last real movement. */
  motionHeading: number | null
  /** The last few distinct fixes (time, metres along), for "how far in the last minutes". */
  recent: { t: number; along: number | null }[]
}

const tracks = new Map<string, Track>()

export type TrackInput = {
  id: string
  route: string
  dir: Direction
  lat: number
  lng: number
  gpsHeading: number | null
}

/** One movement between two distinct fixes along the route, for stop passages and traffic. */
export type Fix = { a0: number; a1: number; t0: number; t1: number }

export type TrackOutput = {
  along: number | null
  offset: number | null
  heading: number
  headingSource: 'gps' | 'route' | 'motion'
  speedKmh: number | null
  speedSamples: number
  state: VehicleState
  fixAge: number
  /** Set when this call saw a new position that moved forward along the route. */
  fix: Fix | null
  /** Metres moved along the route over the last ~3 minutes (null: not enough history). */
  progress: { meters: number; seconds: number } | null
}

export function track(input: TrackInput, line: Polyline | null, stops: LineStop[] | null, now = Date.now()): TrackOutput {
  const key = `${input.id}|${input.route}|${input.dir}`
  const pos = { lat: input.lat, lng: input.lng }
  const prev = tracks.get(key)
  let fix: Fix | null = null
  let proj = line ? project(line, pos, prev?.along ?? undefined) : null
  // The continuity hint can pin a bus to the wrong end of a loop line (end = start):
  // if that leaves it off the route but it fits somewhere else, trust the position.
  if (line && proj !== null && proj.offset > OFF_ROUTE && prev?.along != null) {
    const free = project(line, pos)
    if (free && free.offset <= OFF_ROUTE) proj = free
  }
  const onRoute = proj !== null && proj.offset <= OFF_ROUTE
  const along = proj !== null && onRoute ? proj.along : null

  let t: Track
  if (!prev) {
    t = { key, pos, along, changedAt: now, seenAt: now, speed: null, samples: 0, motionHeading: null, recent: [{ t: now, along }] }
    tracks.set(key, t)
  } else {
    t = prev
    t.seenAt = now
    const moved = distance(prev.pos, pos)
    if (moved >= SAME_POSITION) {
      const dt = (now - prev.changedAt) / 1000
      // Distance driven: along the route when both fixes are on it, else straight line.
      let ds = along !== null && prev.along !== null ? along - prev.along : moved
      if (ds < 0 && ds > -40) ds = 0 // GPS wobble around a stop
      if (dt > 0 && dt < 240 && ds >= 0) {
        const v = ds / dt
        if (v <= MAX_SPEED) {
          const alpha = 1 - Math.exp(-dt / TAU)
          t.speed = t.speed === null ? v : t.speed + alpha * (v - t.speed)
          t.samples++
          if (along !== null && prev.along !== null && along >= prev.along) fix = { a0: prev.along, a1: along, t0: prev.changedAt, t1: now }
        }
      } else if (ds < -300 || dt >= 240) {
        // New trip (back at the start) or a long gap: start the speed over.
        t.speed = null
        t.samples = 0
      }
      if (moved > 15) t.motionHeading = bearing(prev.pos, pos)
      t.pos = pos
      t.along = along
      t.changedAt = now
      t.recent.push({ t: now, along })
      if (t.recent.length > 16) t.recent.shift()
    } else if (along !== null && t.along === null) {
      t.along = along
    }
  }

  const fixAge = Math.max(0, Math.round((now - t.changedAt) / 1000))
  let speed = t.speed
  if (speed !== null && fixAge > STANDING_AFTER) {
    // Not moved for a while: let the speed fall off towards zero.
    speed *= Math.exp(-(fixAge - STANDING_AFTER) / 20)
  }

  // Heading: the bus's own compass when it sends one, else the direction of the street it
  // is on (the route shape), else the direction it last moved in.
  let heading = 0
  let headingSource: TrackOutput['headingSource'] = 'route'
  if (input.gpsHeading !== null && Number.isFinite(input.gpsHeading)) {
    heading = input.gpsHeading
    headingSource = 'gps'
  } else if (proj && onRoute && line) {
    const a = line.points[proj.segment]
    const b = line.points[proj.segment + 1]
    heading = bearing(a, b)
  } else if (t.motionHeading !== null) {
    heading = t.motionHeading
    headingSource = 'motion'
  }

  let state: VehicleState
  if (!onRoute && line) state = 'offRoute'
  else if (fixAge > STALE_AFTER) state = 'stale'
  else if (speed !== null && speed > 4) state = 'moving'
  else if (speed !== null && speed > 1.2) state = 'slow'
  else if (fixAge > STANDING_AFTER || (speed !== null && speed <= 1.2)) {
    const nearStop = along !== null && stops?.some((s) => Math.abs(s.along - along) < 35)
    state = nearStop ? 'atStop' : 'stopped'
  } else state = 'moving'

  // Progress over the last ~3 minutes: from the newest fix at least 150 s old to now.
  let progress: TrackOutput['progress'] = null
  if (t.along !== null) {
    for (let i = t.recent.length - 1; i >= 0; i--) {
      const r = t.recent[i]
      if (now - r.t >= 150) {
        if (r.along !== null && now - r.t <= 420) progress = { meters: Math.max(0, t.along - r.along), seconds: Math.round((now - r.t) / 1000) }
        break
      }
    }
  }

  return {
    fix,
    progress,
    along,
    offset: proj ? Math.round(proj.offset) : null,
    heading: Math.round(heading),
    headingSource,
    speedKmh: speed === null ? null : Math.round(speed * 3.6),
    speedSamples: t.samples,
    state,
    fixAge,
  }
}

/** Previous speed for a vehicle, from any route it was tracked on (for stop arrivals). */
export function knownSpeed(id: string): { speedKmh: number | null; heading: number | null } {
  let best: Track | null = null
  for (const t of tracks.values()) {
    if (t.key.startsWith(`${id}|`) && (!best || t.seenAt > best.seenAt)) best = t
  }
  if (!best || best.speed === null) return { speedKmh: null, heading: best?.motionHeading ?? null }
  return { speedKmh: Math.round(best.speed * 3.6), heading: best.motionHeading }
}

export function sweepTracks(now = Date.now()) {
  for (const [key, t] of tracks) if (now - t.seenAt > FORGET_AFTER) tracks.delete(key)
}
