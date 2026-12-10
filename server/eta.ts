// How long a bus takes between stops, learnt from the buses themselves.
//
// Every time a bus passes two consecutive stops, the time between them is stored (see
// fleet.ts → store.addSegment). For each stretch, by kind of day and hour, we keep rolling
// log-normal statistics (travel times are skewed: a red light or a jam makes them longer,
// nothing makes them much shorter). An estimate for a stretch then blends:
//
//   1. what buses of this line took on it in the last ~25 minutes (today's traffic),
//   2. what it usually takes at this hour on this kind of day (history),
//   3. a plain model (length / typical speed + 15 s at the stop) while there is no data,
//
// and, without recent same-line data, is stretched when other lines' buses currently
// measure that street slower than usual (traffic.ts).

import { trClock } from './clock.ts'
import type { Geometry } from './network.ts'
import { statKey, store, type SegStat } from './store.ts'
import { stretchFactor } from './traffic.ts'
import { clamp, median } from './util.ts'

export const DWELL = 15 // s at a stop

/** Typical running speed of a city bus, km/h, by Turkish time of day. */
export function typicalKmh(t: number): number {
  const c = trClock(t)
  const h = c.minutes / 60
  if (h < 6.5 || h >= 22) return 30
  if (c.dayType === 0 && ((h >= 7 && h < 9.5) || (h >= 16.5 && h < 19.5))) return 17
  return 22
}

const recent = new Map<string, { t: number; secs: number }[]>()
const RECENT_WINDOW = 25 * 60_000

export function noteRecent(key: string, seg: number, t: number, secs: number) {
  const k = `${key}|${seg}`
  const list = recent.get(k) ?? []
  list.push({ t, secs })
  while (list.length > 6 || (list.length && t - list[0].t > RECENT_WINDOW)) list.shift()
  recent.set(k, list)
}

export type SegTime = { mean: number; sd: number; source: 'recent' | 'history' | 'model' }

function combine(stats: Map<string, SegStat>, seg: number, day: number, hour: number): SegStat | null {
  let n = 0
  let s1 = 0
  let s2 = 0
  for (const [h, w] of [
    [hour, 1],
    [hour - 1, 0.5],
    [hour + 1, 0.5],
  ] as const) {
    const st = stats.get(statKey(seg, day, (h + 24) % 24))
    if (!st) continue
    n += st[0] * w
    s1 += st[1] * w
    s2 += st[2] * w
  }
  return n >= 3 ? [n, s1, s2] : null
}

/** Seconds from passing stop `seg` to passing stop `seg + 1`, for a bus there at time `t`. */
export function segmentTime(geo: Geometry, seg: number, t: number, now = Date.now()): SegTime {
  const a = geo.stops[seg]
  const b = geo.stops[seg + 1]
  const len = a && b ? Math.max(0, b.along - a.along) : 0
  const model = Math.max(8, len / (typicalKmh(t) / 3.6) + DWELL)
  let mean = model
  let sd = model * 0.3 + 10
  let source: SegTime['source'] = 'model'

  const c = trClock(t)
  const st = combine(store.segmentStats(geo.route, geo.dir), seg, c.dayType, c.hour)
  if (st) {
    const [n, s1, s2] = st
    const mu = s1 / n
    const v = Math.max(0.005, s2 / n - mu * mu)
    const histMean = Math.exp(mu + v / 2)
    const histSd = histMean * Math.sqrt(Math.exp(v) - 1)
    // Trust history more as it grows.
    const w = n / (n + 4)
    mean = w * histMean + (1 - w) * model
    sd = w * histSd + (1 - w) * sd
    source = 'history'
  }

  // Today's traffic: what this line's buses took here in the last minutes. Matters most
  // for the near future.
  const soon = Math.abs(t - now) < 30 * 60_000
  const list = soon ? recent.get(`${geo.key}|${seg}`)?.filter((r) => now - r.t < RECENT_WINDOW) : undefined
  if (list?.length) {
    const m = median(list.map((r) => r.secs))!
    const w = clamp(0.35 + 0.15 * list.length, 0.35, 0.75)
    mean = w * m + (1 - w) * mean
    source = 'recent'
  } else if (soon && a && b) {
    const f = stretchFactor(geo, a.along, b.along, now)
    if (f !== null && f > 1.05) mean = mean * (1 + (f - 1) * 0.6)
  }
  return { mean, sd: Math.max(5, sd), source }
}

/**
 * Seconds (and uncertainty) to every stop ahead of a bus at `along` metres, given its
 * own measured speed. Result: [stop index, seconds, sigma seconds].
 */
export function vehicleEtas(geo: Geometry, along: number, speedKmh: number | null, samples: number, now: number, extraDelay = 0): [number, number, number][] {
  const stops = geo.stops
  const out: [number, number, number][] = []
  let k = -1
  for (let i = 0; i < stops.length; i++) if (stops[i].along <= along + 15) k = i
  let t = extraDelay
  let variance = 0
  for (let j = k + 1; j < stops.length; j++) {
    if (j === k + 1) {
      const remaining = Math.max(0, stops[j].along - along)
      if (k < 0) {
        t += remaining / (typicalKmh(now) / 3.6)
      } else {
        const st = segmentTime(geo, k, now, now)
        const segLen = Math.max(1, stops[j].along - stops[k].along)
        const frac = clamp(remaining / segLen, 0, 1)
        let part = frac * st.mean
        // Close by, the bus's own pace says the most.
        if (speedKmh !== null && samples >= 2 && speedKmh >= 5 && remaining < 2000) {
          const own = remaining / (clamp(speedKmh, 8, 60) / 3.6)
          part = 0.5 * part + 0.5 * own
        }
        t += part
        variance += (frac * st.sd) ** 2
      }
    } else {
      const st = segmentTime(geo, j - 1, now + t * 1000, now)
      t += st.mean
      variance += st.sd ** 2
    }
    out.push([j, Math.round(t), Math.round(Math.sqrt(variance) + 20)])
  }
  return out
}

/** Seconds from the first stop to each stop, for a bus leaving at `departAt`. */
export function tripProfile(geo: Geometry, departAt: number, now = Date.now()): { secs: number[]; sigma: number[] } {
  const secs = [0]
  const sigma = [0]
  let t = 0
  let variance = 0
  for (let j = 1; j < geo.stops.length; j++) {
    const st = segmentTime(geo, j - 1, departAt + t * 1000, now)
    t += st.mean
    variance += st.sd ** 2
    secs.push(Math.round(t))
    sigma.push(Math.round(Math.sqrt(variance)))
  }
  return { secs, sigma }
}
