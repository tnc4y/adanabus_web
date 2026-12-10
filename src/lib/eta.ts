// Arrival estimates along a line. The server computes them (server/eta.ts) from travel
// times it has measured between stops, today's traffic and each bus's own pace; here we
// only read them and count down the seconds since the answer arrived.

import type { LineDetail, Vehicle } from './types'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Typical running speed of a city bus between stops, km/h, by time of day (for the explainer). */
export function typicalKmh(now = new Date()): number {
  const h = now.getHours() + now.getMinutes() / 60
  const weekend = now.getDay() === 0 || now.getDay() === 6
  if (h < 6.5 || h >= 22) return 30
  if (!weekend && ((h >= 7 && h < 9.5) || (h >= 16.5 && h < 19.5))) return 17
  return 22
}

/** Seconds elapsed since the line's data was produced. */
export const elapsedSince = (line: LineDetail, now: number) => Math.max(0, (now - line.updatedAt) / 1000)

/** Seconds until `v` reaches stop number `index`, or null when it has passed it / will not. */
export function etaTo(v: Vehicle, index: number, elapsed = 0): number | null {
  for (const [i, s] of v.etas) if (i === index) return Math.max(0, s - elapsed)
  return null
}

/** Uncertainty of that estimate, seconds. */
export function etaSigma(v: Vehicle, index: number): number | null {
  for (const [i, , sg] of v.etas) if (i === index) return sg
  return null
}

export type StopEta = { vehicleId: string | null; seconds: number; planned: boolean }

/**
 * For every stop on a line: the soonest buses still to come. Buses already on the way
 * first; where none is coming, the next departure from the first stop plus the travel time.
 */
export function lineEtas(line: LineDetail, now: number): Map<string, StopEta[]> {
  const out = new Map<string, StopEta[]>()
  const elapsed = elapsedSince(line, now)
  line.stops.forEach((stop, i) => {
    const list: StopEta[] = []
    for (const v of line.vehicles) {
      const s = etaTo(v, i, elapsed)
      if (s !== null) list.push({ vehicleId: v.id, seconds: s, planned: false })
    }
    if (list.length < 2) {
      for (const d of line.departures) {
        if (d.vehicleId && line.vehicles.some((v) => v.id === d.vehicleId && v.etas.length)) continue
        const secs = (d.at - now) / 1000 + (line.profile[i] ?? 0)
        if (secs >= 0) list.push({ vehicleId: d.vehicleId, seconds: secs, planned: true })
        if (list.length >= 2) break
      }
    }
    list.sort((a, b) => a.seconds - b.seconds)
    if (list.length) out.set(stop.id, list.slice(0, 2))
  })
  return out
}

/** How far along the whole route the vehicle is, 0–1. */
export function progress(vehicle: Vehicle, length: number): number {
  if (vehicle.along === null || length <= 0) return 0
  return clamp(vehicle.along / length, 0, 1)
}
