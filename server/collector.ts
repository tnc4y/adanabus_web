// The collector: keeps polling every line's live buses in the background, so the fleet
// (fleet.ts), the learnt travel times (eta.ts) and the street speeds (traffic.ts) stay
// current even when nobody is looking at a line.
//
// It polls with the buses-only request (~0.6 KB), at a pace that follows demand:
//   someone is looking at the line  every 10 s
//   the line has buses out          every 30 s (COLLECT_INTERVAL)
//   a departure is near / the other direction is running   every 60 s
//   otherwise                       every 5 min
// In "demand" mode (COLLECTOR=off on the server, always in the browser) it polls only the
// lines someone is looking at, and every line while the city map is open.

import { atClock, scheduleDay } from './clock.ts'
import { activeOn, ingest, sweepFleet } from './fleet.ts'
import { allKeys, fetchGeometry, geometryOf, loadSavedNetwork, partnerOf, refreshNetwork, shapeMaxAge } from './network.ts'
import { platform } from './platform.ts'
import { store } from './store.ts'
import { sweepTracks } from './tracker.ts'
import { flushTraffic, sweepTraffic } from './traffic.ts'
import { kk } from './upstream.ts'

const mode = () => platform().background.mode
const activeEvery = () => Math.max(15_000, platform().background.activeEvery)
const WATCHED_EVERY = 10_000
const NEAR_EVERY = 60_000
const QUIET_EVERY = 5 * 60_000
const PARALLEL = 4

const watched = new Map<string, number>()
const due = new Map<string, number>()
const inflight = new Map<string, Promise<void>>()
const polledOnce = new Set<string>()
let keys: string[] = []
let citySeen = 0
let networkReady = false
let pollsTotal = 0
let pollErrors = 0
let paused = false

/** Stops polling while nobody can see the page (the browser tab is hidden). */
export function setPaused(value: boolean) {
  paused = value
}

export function watch(key: string) {
  const now = Date.now()
  watched.set(key, now)
  due.set(key, Math.min(due.get(key) ?? now, now + WATCHED_EVERY))
}

export function cityWanted() {
  citySeen = Date.now()
}

function intervalFor(key: string, count: number, now: number): number {
  if (now - (watched.get(key) ?? 0) < 2 * 60_000) return WATCHED_EVERY
  if (count > 0) return activeEvery()
  const geo = geometryOf(key)
  if (geo) {
    const partner = partnerOf(geo)
    if (partner && activeOn(partner.key, now) > 0) return NEAR_EVERY
    const soon = geo.schedule[scheduleDay(now)].some((t) => {
      const at = atClock(now, t)
      return at > now - 60 * 60_000 && at < now + 20 * 60_000
    })
    if (soon) return NEAR_EVERY
  }
  return QUIET_EVERY
}

/** Polls one line now (shared if a poll is already running). */
export function pollLine(key: string): Promise<void> {
  const running = inflight.get(key)
  if (running) return running
  const job = (async () => {
    const [route, dir] = key.split('|') as [string, '0' | '1']
    let geo = geometryOf(key)
    let buses
    if (!geo || Date.now() - geo.fetchedAt > shapeMaxAge()) {
      const got = await fetchGeometry(route, dir)
      if (!got) {
        due.set(key, Date.now() + QUIET_EVERY)
        return
      }
      geo = got.geo
      buses = got.buses
    } else {
      buses = await kk.buses(route, dir)
    }
    const now = Date.now()
    ingest(geo, buses, now)
    polledOnce.add(key)
    pollsTotal++
    due.set(key, now + intervalFor(key, buses.length, now))
  })()
    .catch((error) => {
      pollErrors++
      due.set(key, Date.now() + 60_000)
      throw error
    })
    .finally(() => inflight.delete(key))
  inflight.set(key, job)
  return job
}

function tick() {
  if (paused) return
  const now = Date.now()
  const wantAll = mode() === 'full' || now - citySeen < 3 * 60_000
  const ready = keys
    .filter((k) => (due.get(k) ?? 0) <= now && !inflight.has(k))
    .filter((k) => now - (watched.get(k) ?? 0) < 2 * 60_000 || (wantAll && (networkReady || geometryOf(k))))
    .sort((a, b) => (due.get(a) ?? 0) - (due.get(b) ?? 0))
  for (const k of ready) {
    if (inflight.size >= PARALLEL) break
    pollLine(k).catch(() => {})
  }
}

/** True until (nearly) every line has been polled once. */
export function warming(): boolean {
  return keys.length === 0 || polledOnce.size < keys.length * 0.9
}

export function collectorStatus() {
  return { mode: mode(), lines: keys.length, polled: polledOnce.size, polls: pollsTotal, errors: pollErrors, inflight: inflight.size, networkReady }
}

/** Starts the background work once per process (a dev-server restart replaces the old one). */
export function startBackground() {
  const g = globalThis as { __adanabusStop?: () => void }
  g.__adanabusStop?.()
  const saved = loadSavedNetwork()

  const refreshKeys = async () => {
    try {
      keys = await allKeys()
    } catch {
      // try again on the next timer
    }
  }
  const refresh = async () => {
    await refreshKeys()
    await saved
    if (!platform().background.refreshNetwork) {
      networkReady = true
      return
    }
    try {
      await refreshNetwork((geo, buses) => {
        const now = Date.now()
        ingest(geo, buses, now)
        polledOnce.add(geo.key)
        due.set(geo.key, now + intervalFor(geo.key, buses.length, now))
      })
      networkReady = true
    } catch {
      // keep going with what we have
    }
  }
  void refresh()

  const timers = [
    setInterval(tick, 1500),
    setInterval(() => {
      store.flush()
      flushTraffic()
    }, 10_000),
    setInterval(() => {
      const now = Date.now()
      sweepTracks(now)
      sweepFleet(now)
      sweepTraffic(now)
      if (!keys.length) void refreshKeys()
    }, 60_000),
    setInterval(() => void refresh(), 60 * 60_000),
    setInterval(() => store.prune(), 24 * 3600_000),
  ]
  for (const t of timers) (t as { unref?: () => void }).unref?.()
  g.__adanabusStop = () => {
    for (const t of timers) clearInterval(t)
    flushTraffic()
    store.close()
  }
}

export function stopBackground() {
  ;(globalThis as { __adanabusStop?: () => void }).__adanabusStop?.()
}
