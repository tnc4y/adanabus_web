// Talks to the two upstream services. The Adana API answers CORS only for its own site,
// so only Node calls it (the line list); Kentkart answers any origin, so the browser engine
// (src/engine/worker.ts) calls it directly too.

import { KENTKART_CLIENT_TOKEN } from './defaults.ts'
import { platform } from './platform.ts'

const ADANA = 'https://akillikentapi.adana.bel.tr/api'
const KENTKART = 'https://service.kentkart.com/rl1/api/sep'
const REGION = '003'

const env = (key: string) => platform().env(key).trim()

async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 15_000): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

// ── Adana Akıllı Kent API ────────────────────────────────────────────────────

let adanaToken: string | null = null
let tokenPromise: Promise<string> | null = null

async function getAdanaToken(force = false): Promise<string> {
  if (adanaToken && !force) return adanaToken
  if (tokenPromise && !force) return tokenPromise
  const email = env('ADANA_EMAIL')
  const password = env('ADANA_PASSWORD')
  if (!email || !password) throw new Error('Adana API hesabı (ADANA_EMAIL, ADANA_PASSWORD) tanımlı değil.')
  tokenPromise = (async () => {
    const res = await fetchWithTimeout(`${ADANA}/token`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ email, password }),
    })
    if (!res.ok) throw new Error(`Token alınamadı (${res.status})`)
    const json = (await res.json()) as Record<string, unknown>
    const token = String(json.token ?? json.access_token ?? '')
    if (!token) throw new Error('Token yanıtı boş.')
    adanaToken = token
    return token
  })()
  try {
    return await tokenPromise
  } finally {
    tokenPromise = null
  }
}

async function adanaPost<T>(path: string, form?: Record<string, string>): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getAdanaToken(attempt > 0)
    const res = await fetchWithTimeout(`${ADANA}/${path}`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json',
      },
      // The API rejects a POST without a body (HTTP 411).
      body: form ? new URLSearchParams(form) : '{}',
    })
    if (res.status === 401 || res.status === 403) continue
    if (!res.ok) throw new Error(`Adana API ${path}: ${res.status}`)
    return (await res.json()) as T
  }
  throw new Error(`Adana API ${path}: yetki reddedildi`)
}

export type AdanaRoute = {
  Id: number
  DisplayRouteCode: string
  RouteCode: string
  Name: string
  Direction: string
  FirstStopId: string
  LastStopId: string
  Active: string
  IsDeleted: string
}

export const adana = {
  routes: () => adanaPost<AdanaRoute[]>('buses'),
  nearbyStops: (lat: number, lon: number) =>
    adanaPost<{ Id: number; Name: string; Lat: string; Lon: string; Distance: string }[]>('nearByStops', {
      lat: String(lat),
      lon: String(lon),
    }),
  stopTimes: (busId: string) =>
    adanaPost<{ StopId: string; BusId: string; PassTime: string; DayType: string }[]>('stopBusTimeBusId', { BusId: busId }),
}

// ── Kentkart ─────────────────────────────────────────────────────────────────

export type KkBus = {
  busId: string
  lat: string
  lng: string
  plateNumber?: string
  plate?: string
  stopId?: string
  bearing?: string
  disabledPerson?: string
  ac?: string
  bike?: string
  busLabel?: string
  displayRouteCode?: string
  displayName?: string
  headSign?: string
  direction?: string
  stopDiff?: string
  timeDiff?: string
}

export type KkStop = {
  seq: string
  lat: string
  lng: string
  stopId: string
  stopName: string
  routes: string
  busOnStop?: string
}

export type KkPath = {
  headSign: string
  displayRouteCode: string
  direction: string
  pointList: { seq: string; lat: string; lng: string }[]
  busList: KkBus[]
  busStopList: KkStop[]
  scheduleList?: { description: string; serviceId: string; timeList: { departureTime: string }[] }[]
}

type KkResult = { result?: { code: number; message: string } }

/**
 * Asks Kentkart. With `noneIsEmpty`, its "Sonuç Bulunamadı" (nothing found: e.g. no bus is
 * heading for a stop right now) is an empty answer rather than an error.
 */
async function kentkart<T extends KkResult>(path: string, params: Record<string, string>, noneIsEmpty = false): Promise<T> {
  const token = env('KENTKART_TOKEN') || KENTKART_CLIENT_TOKEN
  const url = new URL(`${KENTKART}/${path}`)
  url.search = new URLSearchParams({ region: REGION, lang: 'tr', authType: '3', token, ...params }).toString()
  let lastError: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchWithTimeout(url.toString(), { headers: { Accept: 'application/json' } })
      if (!res.ok) throw new Error(`Kentkart ${path}: ${res.status}`)
      const json = (await res.json()) as T
      if (json.result && json.result.code !== 0) {
        if (noneIsEmpty && /bulunamad/i.test(json.result.message ?? '')) return {} as T
        throw new Error(`Kentkart ${path}: ${json.result.message}`)
      }
      return json
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}

export const kk = {
  path: async (route: string, dir: string) => {
    const json = await kentkart<KkResult & { pathList?: KkPath[] }>('pathInfo', {
      displayRouteCode: route,
      direction: dir,
      resultType: '111111',
    })
    return json.pathList?.[0] ?? null
  },
  /** Only the live buses of a line: ~0.6 KB instead of ~55 KB with shape and stops. */
  buses: async (route: string, dir: string) => {
    const json = await kentkart<KkResult & { pathList?: KkPath[] }>('pathInfo', {
      displayRouteCode: route,
      direction: dir,
      resultType: '010000',
    })
    return json.pathList?.[0]?.busList ?? []
  },
  arrivals: (stopId: string) =>
    kentkart<
      KkResult & {
        stopInfo?: { busStopid: string; busStopName: string; lat: string; lng: string }
        busList?: KkBus[]
        routeList?: { displayRouteCode: string; name: string; headSign: string; direction: string }[]
      }
    >('nearest/bus', { busStopId: stopId }, true),
}

/** Runs `fn` over `items` with at most `limit` in flight. */
export async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  })
  await Promise.all(workers)
  return out
}
