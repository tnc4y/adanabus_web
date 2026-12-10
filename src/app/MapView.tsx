import { useEffect, useMemo, useRef } from 'react'

import { routeColor } from '@/lib/colors'
import type { Theme } from '@/lib/theme'
import type { LatLng } from '@/lib/geo'
import type { CitySnapshot, Stop } from '@/lib/types'
import { TransitMap, type MapStop, type MapVehicle } from '@/map/transitMap'

import type { Scene } from './context'

type Props = {
  theme: Theme
  scene: Scene
  catalog: Stop[] | null
  city: CitySnapshot | null
  user: { lat: number; lng: number; accuracy: number } | null
  padding: { top: number; bottom: number; left: number; right: number }
  mapRef: React.RefObject<TransitMap | null>
  onStop: (id: string) => void
  onVehicle: (id: string) => void
  onMapClick: (p: LatLng) => void
}

export function MapView({ theme, scene, catalog, city, user, padding, mapRef, onStop, onVehicle, onMapClick }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const handlers = useRef({ onStop, onVehicle, onMapClick })
  handlers.current = { onStop, onVehicle, onMapClick }

  useEffect(() => {
    const map = new TransitMap(el.current!, theme, {
      onStop: (id) => handlers.current.onStop(id),
      onVehicle: (id) => handlers.current.onVehicle(id),
      onMapClick: (p) => handlers.current.onMapClick(p),
    })
    mapRef.current = map
    return () => {
      map.destroy()
      mapRef.current = null
    }
    // The map is made once; theme changes go through setTheme below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => mapRef.current?.setTheme(theme), [theme, mapRef])
  useEffect(() => mapRef.current?.setPadding(padding), [padding.top, padding.bottom, padding.left, padding.right, mapRef]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => mapRef.current?.setLine(scene.line), [scene.line, mapRef])
  useEffect(() => mapRef.current?.setPlan(scene.plan ?? null), [scene.plan, mapRef])
  useEffect(() => mapRef.current?.setUser(user), [user, mapRef])

  const stops = useMemo<MapStop[]>(() => {
    if (!scene.catalog || !catalog) return scene.stops
    const shown = new Set(scene.stops.map((s) => s.id))
    const minor = catalog.filter((s) => !shown.has(s.id)).map((s) => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng, minor: true }))
    return [...minor, ...scene.stops]
  }, [scene.stops, scene.catalog, catalog])

  useEffect(() => mapRef.current?.setStops(stops, scene.selectedStop), [stops, scene.selectedStop, mapRef])

  const vehicles = useMemo<MapVehicle[]>(() => {
    if (scene.vehicles !== 'city') return scene.vehicles
    const seen = new Set<string>()
    // A bus at a terminus can show up in both directions' lists: keep it once.
    return (city?.vehicles ?? []).filter((v) => !seen.has(v.id) && !!seen.add(v.id)).map((v) => ({
      id: v.id,
      route: v.route,
      lat: v.lat,
      lng: v.lng,
      heading: v.heading,
      state: v.state,
      phase: v.phase,
      speedKmh: v.speedKmh,
      color: routeColor(v.route),
    }))
  }, [scene.vehicles, city])

  useEffect(() => mapRef.current?.setVehicles(vehicles, scene.selectedVehicle), [vehicles, scene.selectedVehicle, mapRef])

  // MapLibre gives its container `position: relative`, so the sizing lives on a wrapper.
  return (
    <div className="absolute inset-0" role="region" aria-label="Harita">
      <div ref={el} className="h-full w-full" />
    </div>
  )
}
