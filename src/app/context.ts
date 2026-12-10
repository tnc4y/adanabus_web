import { createContext, useContext, useEffect } from 'react'

import type { Polled } from '@/lib/hooks'
import type { CitySnapshot, RouteInfo, Stop } from '@/lib/types'
import type { MapLine, MapPlan, MapStop, MapVehicle, TransitMap } from '@/map/transitMap'

/** What the map shows for the screen that is open. */
export type Scene = {
  line: MapLine | null
  stops: MapStop[]
  /** Show the background stop catalog (only drawn when zoomed in). */
  catalog: boolean
  selectedStop: string | null
  /** 'city' = every bus in the city, from the city-wide snapshot. */
  vehicles: MapVehicle[] | 'city'
  selectedVehicle: string | null
  /** A planned journey to draw. */
  plan?: MapPlan | null
}

export const EMPTY_SCENE: Scene = { line: null, stops: [], catalog: true, selectedStop: null, vehicles: 'city', selectedVehicle: null, plan: null }

/** A point chosen on the map: a stop when one was tapped, else the tapped spot. */
export type PickedPoint = { lat: number; lng: number; stopId?: string; name?: string }

export type AppContext = {
  routes: Polled<RouteInfo[]>
  catalog: Polled<Stop[]>
  city: Polled<CitySnapshot>
  setScene: (scene: Scene) => void
  map: () => TransitMap | null
  /** Brings the sheet up (mobile) when a screen needs room. */
  expand: (to?: 'half' | 'full') => void
  /** While a handler is set, a tap on the map (or a stop) picks a point instead. */
  pick: (handler: ((p: PickedPoint) => void) | null) => void
  /** The traffic layers are on. */
  traffic: boolean
}

export const Ctx = createContext<AppContext | null>(null)

export function useApp(): AppContext {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useApp outside provider')
  return ctx
}

/** Sets the map's scene while the calling screen is shown. */
export function useScene(scene: Scene, deps: unknown[]) {
  const { setScene } = useApp()
  useEffect(() => {
    setScene(scene)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}
