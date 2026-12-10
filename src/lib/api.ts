import type { FeatureCollection, LineString } from 'geojson'

import type { CitySnapshot, LineDetail, NearbyStop, Place, PlanResult, RouteInfo, Stop, StopArrivals } from './types'

/**
 * Where the API lives. Empty: the same server that serves the page (`npm run dev`, `npm start`).
 * A page served elsewhere can point at a server with VITE_API_BASE, e.g. https://api.example.com.
 */
const API_BASE = (import.meta.env.VITE_API_BASE ?? '').trim().replace(/\/+$/, '')

/**
 * VITE_ENGINE=browser: no server at all. The engine runs in a Web Worker in the page and
 * talks to Kentkart directly (src/engine/). Used for the GitHub Pages build.
 */
const IN_BROWSER = import.meta.env.VITE_ENGINE === 'browser'

/** Absolute address of an API path (map tile URLs must be absolute). */
export const apiUrl = (path: string) => `${API_BASE || location.origin}${path}`

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  if (IN_BROWSER) {
    const { engineRequest } = await import('@/engine/client')
    const r = await engineRequest(path, signal)
    if (r.status >= 400) throw new Error((r.body as { error?: string } | null)?.error ?? `Hata (${r.status})`)
    return r.body as T
  }
  const res = await fetch(apiUrl(path), { signal, headers: { Accept: 'application/json' } })
  if (!res.ok) {
    let message = `Sunucu hatası (${res.status})`
    try {
      const body = (await res.json()) as { error?: string }
      if (body.error) message = body.error
    } catch {
      // not JSON
    }
    throw new Error(message)
  }
  return (await res.json()) as T
}

export const api = {
  routes: (signal?: AbortSignal) => get<RouteInfo[]>('/api/routes', signal),
  line: (route: string, dir: string, signal?: AbortSignal) =>
    get<LineDetail>(`/api/line?route=${encodeURIComponent(route)}&dir=${encodeURIComponent(dir)}`, signal),
  stop: (id: string, signal?: AbortSignal) => get<StopArrivals>(`/api/stop?id=${encodeURIComponent(id)}`, signal),
  stops: (signal?: AbortSignal) => get<Stop[]>('/api/stops', signal),
  nearby: (lat: number, lng: number, radius = 800, signal?: AbortSignal) =>
    get<NearbyStop[]>(`/api/nearby?lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}&radius=${radius}`, signal),
  vehicles: (signal?: AbortSignal) => get<CitySnapshot>('/api/vehicles', signal),
  traffic: (signal?: AbortSignal) => get<FeatureCollection<LineString, { level: number; kmh: number }>>('/api/traffic', signal),
  status: (signal?: AbortSignal) => get<ServerStatus>('/api/status', signal),
  geocode: (q: string, signal?: AbortSignal) => get<Place[]>(`/api/geocode?q=${encodeURIComponent(q)}`, signal),
  plan: (from: { lat: number; lng: number; name: string }, to: { lat: number; lng: number; name: string }, signal?: AbortSignal) => {
    const q = new URLSearchParams({
      from: `${from.lat.toFixed(5)},${from.lng.toFixed(5)}`,
      to: `${to.lat.toFixed(5)},${to.lng.toFixed(5)}`,
      fromName: from.name,
      toName: to.name,
    })
    return get<PlanResult>(`/api/plan?${q}`, signal)
  },
}

export type ServerStatus = {
  collector: { mode: 'full' | 'demand'; lines: number; polled: number; polls: number; errors: number; networkReady: boolean }
  store: { segments: number; trips: number; layovers: number; since: number | null; persistent: boolean }
  trafficTiles: boolean
  now: number
}
