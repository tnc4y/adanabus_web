import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

export type Polled<T> = {
  data: T | null
  error: string | null
  loading: boolean
  updatedAt: number
  refresh: () => void
}

/**
 * Loads `key` with `load` and reloads it every `interval` ms while the tab is visible.
 * Changing `key` starts over; the previous data stays until the new answer arrives only
 * when `keepPrevious` is set.
 */
export function usePolling<T>(
  key: string | null,
  load: (signal: AbortSignal) => Promise<T>,
  interval: number,
  keepPrevious = false,
): Polled<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [updatedAt, setUpdatedAt] = useState(0)
  const loadRef = useRef(load)
  loadRef.current = load
  const [tick, setTick] = useState(0)
  const refresh = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => {
    if (!keepPrevious) {
      setData(null)
      setUpdatedAt(0)
    }
    setError(null)
  }, [key, keepPrevious])

  useEffect(() => {
    if (key === null) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | undefined

    const run = async () => {
      if (stopped) return
      if (document.hidden) {
        timer = setTimeout(run, 1000)
        return
      }
      controller = new AbortController()
      setLoading(true)
      try {
        const value = await loadRef.current(controller.signal)
        if (stopped) return
        setData(value)
        setError(null)
        setUpdatedAt(Date.now())
      } catch (e) {
        if (stopped || (e instanceof DOMException && e.name === 'AbortError')) return
        setError(e instanceof Error ? e.message : 'Bağlantı hatası')
      } finally {
        if (!stopped) setLoading(false)
      }
      if (!stopped && interval > 0) timer = setTimeout(run, interval)
    }
    void run()
    return () => {
      stopped = true
      clearTimeout(timer)
      controller?.abort()
    }
  }, [key, interval, tick])

  return { data, error, loading, updatedAt, refresh }
}

/** Re-renders every `ms` (for "12 sn önce" labels and countdowns). */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}

const desktopQuery = window.matchMedia('(min-width: 900px)')
export function useIsDesktop(): boolean {
  return useSyncExternalStore(
    (l) => {
      desktopQuery.addEventListener('change', l)
      return () => desktopQuery.removeEventListener('change', l)
    },
    () => desktopQuery.matches,
  )
}

// ── User location ────────────────────────────────────────────────────────────

export type GeoState = {
  position: { lat: number; lng: number; accuracy: number; heading: number | null } | null
  status: 'idle' | 'asking' | 'on' | 'denied' | 'unavailable'
}

const GEO_KEY = 'adanabus:geo'
let geo: GeoState = { position: null, status: 'idle' }
const geoListeners = new Set<() => void>()
let watchId: number | null = null

function setGeo(next: Partial<GeoState>) {
  geo = { ...geo, ...next }
  geoListeners.forEach((l) => l())
}

export function startLocation() {
  if (!('geolocation' in navigator)) {
    setGeo({ status: 'unavailable' })
    return
  }
  if (watchId !== null) return
  setGeo({ status: geo.position ? 'on' : 'asking' })
  watchId = navigator.geolocation.watchPosition(
    (p) => {
      localStorage.setItem(GEO_KEY, '1')
      setGeo({
        status: 'on',
        position: {
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          accuracy: p.coords.accuracy,
          heading: p.coords.heading ?? null,
        },
      })
    },
    (err) => {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId)
      watchId = null
      if (err.code === err.PERMISSION_DENIED) localStorage.removeItem(GEO_KEY)
      setGeo({ status: err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable' })
    },
    { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 },
  )
}

if (localStorage.getItem(GEO_KEY) === '1') startLocation()

export function useGeo(): GeoState {
  return useSyncExternalStore(
    (l) => {
      geoListeners.add(l)
      return () => geoListeners.delete(l)
    },
    () => geo,
  )
}
