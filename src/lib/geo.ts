// Geometry shared by the server (tracking, speed) and the browser (animation, ETA).
// Everything is in metres and degrees; no external dependencies.

export type LatLng = { lat: number; lng: number }

const R = 6_371_000
const rad = (deg: number) => (deg * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI

/** Great-circle distance in metres (haversine). */
export function distance(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Initial bearing from a to b, 0–360° clockwise from north. */
export function bearing(a: LatLng, b: LatLng): number {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat))
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng))
  return (deg(Math.atan2(y, x)) + 360) % 360
}

/** A route shape with the distance travelled up to each vertex, for projecting vehicles onto it. */
export type Polyline = {
  points: LatLng[]
  /** cum[i] = metres from the first point to points[i]. */
  cum: number[]
  length: number
}

export function polyline(points: LatLng[]): Polyline {
  const cum = new Array<number>(points.length)
  let total = 0
  for (let i = 0; i < points.length; i++) {
    if (i > 0) total += distance(points[i - 1], points[i])
    cum[i] = total
  }
  return { points, cum, length: total }
}

export type Projection = {
  /** Metres along the line to the projected point. */
  along: number
  /** Metres from the original point to the line (how far off-route it is). */
  offset: number
  /** Index of the segment the point falls on. */
  segment: number
  point: LatLng
}

/**
 * Projects a point onto the polyline (onto segments, not just vertices).
 * `hint` (metres along) keeps a vehicle on the same part of a route that passes the
 * same street twice (loops, out-and-back): candidates near the hint win unless they are
 * clearly worse. This is a light form of map matching with continuity.
 */
export function project(line: Polyline, p: LatLng, hint?: number): Projection | null {
  const { points, cum } = line
  if (points.length < 2) return null
  const kx = Math.cos(rad(p.lat)) * 111_320
  const ky = 110_540
  let best: Projection | null = null
  let bestScore = Infinity
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    const ax = (a.lng - p.lng) * kx
    const ay = (a.lat - p.lat) * ky
    const dx = (b.lng - a.lng) * kx
    const dy = (b.lat - a.lat) * ky
    const len2 = dx * dx + dy * dy
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2))
    const px = ax + t * dx
    const py = ay + t * dy
    const offset = Math.hypot(px, py)
    const along = cum[i] + t * (cum[i + 1] - cum[i])
    // Penalise jumping far from where the vehicle was (going backwards a lot is worse).
    let score = offset
    if (hint !== undefined) {
      const delta = along - hint
      score += delta < -60 ? Math.min(400, -delta * 0.5) : delta > 1500 ? Math.min(400, (delta - 1500) * 0.2) : 0
    }
    if (score < bestScore) {
      bestScore = score
      best = { along, offset, segment: i, point: { lat: a.lat + t * (b.lat - a.lat), lng: a.lng + t * (b.lng - a.lng) } }
    }
  }
  return best
}

/** The point (and heading) at a given distance along the polyline. */
export function pointAt(line: Polyline, along: number): { point: LatLng; heading: number } {
  const { points, cum } = line
  if (points.length === 0) return { point: { lat: 0, lng: 0 }, heading: 0 }
  if (points.length === 1) return { point: points[0], heading: 0 }
  const s = Math.max(0, Math.min(line.length, along))
  // Binary search for the segment.
  let lo = 0
  let hi = cum.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (cum[mid] <= s) lo = mid
    else hi = mid
  }
  const a = points[lo]
  const b = points[hi]
  const segLen = cum[hi] - cum[lo]
  const t = segLen === 0 ? 0 : (s - cum[lo]) / segLen
  return {
    point: { lat: a.lat + t * (b.lat - a.lat), lng: a.lng + t * (b.lng - a.lng) },
    heading: bearing(a, b),
  }
}

/** The part of the polyline between two distances, as a list of points. */
export function slice(line: Polyline, from: number, to: number): LatLng[] {
  const a = Math.max(0, Math.min(from, to))
  const b = Math.min(line.length, Math.max(from, to))
  const out: LatLng[] = [pointAt(line, a).point]
  for (let i = 0; i < line.points.length; i++) {
    if (line.cum[i] > a && line.cum[i] < b) out.push(line.points[i])
  }
  out.push(pointAt(line, b).point)
  return out
}

export function bounds(points: LatLng[]): [[number, number], [number, number]] | null {
  if (points.length === 0) return null
  let minLat = Infinity
  let minLng = Infinity
  let maxLat = -Infinity
  let maxLng = -Infinity
  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat
    if (p.lat > maxLat) maxLat = p.lat
    if (p.lng < minLng) minLng = p.lng
    if (p.lng > maxLng) maxLng = p.lng
  }
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ]
}

/** Smallest signed difference between two headings, -180..180. */
export function headingDelta(from: number, to: number): number {
  return ((to - from + 540) % 360) - 180
}
