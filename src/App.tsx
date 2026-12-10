import { Bus01Icon, Gps01Icon, MinusSignIcon, Moon02Icon, PlusSignIcon, Sun03Icon, TrafficLightIcon } from '@hugeicons/core-free-icons'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { GlassButton, GlassButtonGroup, GlassButtonGroupItem } from '@/components/liquid-glass'
import { GlassToaster, toast } from '@/components/liquid-glass/glass-toast'
import { Icon } from '@/components/ui'
import { api, apiUrl } from '@/lib/api'
import { startLocation, useGeo, useIsDesktop, usePolling } from '@/lib/hooks'
import type { LatLng } from '@/lib/geo'
import { setTraffic, useTrafficPref } from '@/lib/prefs'
import { navigate, parse, useRoute } from '@/lib/router'
import { toggleTheme, useTheme } from '@/lib/theme'
import type { TransitMap } from '@/map/transitMap'

import { Ctx, EMPTY_SCENE, useApp, type AppContext, type PickedPoint, type Scene } from './app/context'
import { MapView } from './app/MapView'
import { Sheet, type Snap } from './app/Sheet'
import { FavoritesView } from './views/FavoritesView'
import { Header, type RootTab } from './views/Header'
import { LinesView } from './views/LinesView'
import { LineView } from './views/LineView'
import { NearbyView } from './views/NearbyView'
import { PlanView } from './views/PlanView'
import { RideView } from './views/RideView'
import { StopView } from './views/StopView'

const PANEL_WIDTH = 420

export default function App() {
  const theme = useTheme()
  const route = useRoute()
  const desktop = useIsDesktop()
  const geo = useGeo()
  const mapRef = useRef<TransitMap | null>(null)
  const [scene, setScene] = useState<Scene>(EMPTY_SCENE)
  const [snap, setSnap] = useState<Snap>('half')
  const [sheetHeight, setSheetHeight] = useState(0)

  const routes = usePolling('routes', (s) => api.routes(s), 0, true)
  const catalog = usePolling('stops', (s) => api.stops(s), 0, true)
  const wantCity = scene.vehicles === 'city'
  const [cityInterval, setCityInterval] = useState(4000)
  const city = usePolling(wantCity ? 'city' : null, (s) => api.vehicles(s), cityInterval, true)
  useEffect(() => setCityInterval(city.data && !city.data.warming ? 20_000 : 4000), [city.data])

  // Traffic: street speeds measured by the buses (always), and TomTom's layer when the
  // server has a key for it.
  const trafficOn = useTrafficPref()
  const status = usePolling('status', (s) => api.status(s), 0, true)
  const cityTraffic = usePolling(trafficOn ? 'traffic' : null, (s) => api.traffic(s), 60_000, true)
  useEffect(() => mapRef.current?.setCityTraffic(trafficOn ? cityTraffic.data : null), [trafficOn, cityTraffic.data])
  useEffect(() => {
    const tiles = trafficOn && status.data?.trafficTiles ? apiUrl(`/api/traffic-tile/{z}/{x}/{y}.png${theme === 'dark' ? '?dark=1' : ''}`) : null
    mapRef.current?.setTrafficTiles(tiles)
  }, [trafficOn, status.data, theme])

  // Picking a point on the map (journey planner).
  const pickRef = useRef<((p: PickedPoint) => void) | null>(null)
  const pick = useCallback((handler: ((p: PickedPoint) => void) | null) => {
    pickRef.current = handler
    mapRef.current?.setPicking(!!handler)
  }, [])

  // Retry the two one-off loads if they failed (the API may have been warming up).
  useEffect(() => {
    if (!routes.error && !catalog.error) return
    const t = setTimeout(() => {
      if (routes.error) routes.refresh()
      if (catalog.error) catalog.refresh()
    }, 8000)
    return () => clearTimeout(t)
  }, [routes.error, catalog.error]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (geo.status === 'denied') toast.error('Konum izni verilmedi', { description: 'Yakındaki durakları görmek için tarayıcıdan konum izni ver.' })
    if (geo.status === 'unavailable') toast.warning('Konum alınamadı', { description: 'Cihazın konumu şu an belirlenemiyor.' })
  }, [geo.status])

  // A detail screen needs room on a phone: bring the sheet up.
  const detail = route.name === 'line' || route.name === 'stop' || route.name === 'ride'
  useEffect(() => {
    if (detail) setSnap((s) => (s === 'peek' ? 'half' : s))
  }, [detail, route])

  const expand = useCallback((to: 'half' | 'full' = 'half') => setSnap((s) => (s === 'full' ? s : to)), [])
  const ctx = useMemo<AppContext>(
    () => ({ routes, catalog, city, setScene, map: () => mapRef.current, expand, pick, traffic: trafficOn }),
    [routes, catalog, city, expand, pick, trafficOn],
  )

  const padding = desktop ? { top: 24, bottom: 24, left: PANEL_WIDTH + 36, right: 80 } : { top: 70, bottom: sheetHeight + 12, left: 16, right: 64 }

  const onStop = useCallback((id: string) => {
    if (pickRef.current) {
      const s = catalog.data?.find((x) => x.id === id)
      if (s) pickRef.current({ lat: s.lat, lng: s.lng, stopId: s.id, name: s.name })
      return
    }
    const r = parseCurrent()
    if (r.name === 'line') navigate({ ...r, stop: r.stop === id ? undefined : id }, { replace: true })
    else navigate({ name: 'stop', id })
  }, [catalog.data])
  const onMapClick = useCallback((p: LatLng) => pickRef.current?.(p), [])
  const onVehicle = useCallback(
    (id: string) => {
      const r = parseCurrent()
      if (r.name === 'line') {
        navigate({ ...r, vehicle: r.vehicle === id ? undefined : id }, { replace: true })
        return
      }
      // Elsewhere, open the bus's line with it selected.
      const v = city.data?.vehicles.find((x) => x.id === id)
      if (v) navigate({ name: 'line', code: v.route, dir: v.dir, vehicle: v.id })
    },
    [city.data],
  )

  const tab: RootTab = route.name === 'lines' ? 'lines' : route.name === 'favorites' ? 'favorites' : route.name === 'plan' ? 'plan' : 'nearby'
  const content = (
    <>
      {route.name === 'nearby' && <NearbyView />}
      {route.name === 'lines' && <LinesView />}
      {route.name === 'favorites' && <FavoritesView />}
      {route.name === 'line' && <LineView key={`${route.code}-${route.dir}`} code={route.code} dir={route.dir} vehicleId={route.vehicle} stopId={route.stop} />}
      {route.name === 'stop' && <StopView key={route.id} id={route.id} />}
      {route.name === 'ride' && <RideView key={`${route.code}-${route.dir}-${route.vehicle}`} code={route.code} dir={route.dir} vehicleId={route.vehicle} stopId={route.stop} />}
      {route.name === 'plan' && <PlanView from={route.from} to={route.to} />}
    </>
  )
  const header = detail ? null : <Header tab={tab} compact={!desktop} />

  return (
    <Ctx.Provider value={ctx}>
      <div className="fixed inset-0 overflow-hidden bg-[var(--bg)]">
        <MapView
          theme={theme}
          scene={scene}
          catalog={catalog.data}
          city={city.data}
          user={geo.position}
          padding={padding}
          mapRef={mapRef}
          onStop={onStop}
          onVehicle={onVehicle}
          onMapClick={onMapClick}
        />

        <MapControls desktop={desktop} bottom={desktop ? 24 : sheetHeight + 16} />

        {desktop ? (
          <aside
            aria-label="Bilgi paneli"
            className="panel absolute top-3 bottom-3 left-3 z-20 flex flex-col overflow-hidden rounded-[28px] shadow-[0_20px_60px_-20px_rgb(0_0_0/0.35)]"
            style={{ width: PANEL_WIDTH }}
          >
            {header}
            <div className="scroll-area min-h-0 flex-1">{content}</div>
          </aside>
        ) : (
          <>
            {!detail && <MobileTop />}
            <Sheet snap={snap} onSnap={setSnap} onVisibleHeight={setSheetHeight} header={header}>
              {content}
            </Sheet>
          </>
        )}

        <GlassToaster side="top" align="center" aria-label="Bildirimler" labels={{ less: 'Daha az', clear: 'Temizle' }} />
      </div>
    </Ctx.Provider>
  )
}

/** The route as it is right now (the map's click handlers outlive renders). */
const parseCurrent = () => parse(location.hash)

/** The app's name on top of the map on a phone (the panel shows it on a desktop). */
function MobileTop() {
  return (
    <div className="pointer-events-none absolute top-0 inset-x-0 z-10 flex items-center gap-2 px-4" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}>
      <div className="panel pointer-events-auto flex h-10 items-center gap-2 rounded-full pr-4 pl-1.5 shadow-lg">
        <span className="grid size-7 place-items-center rounded-full bg-[var(--accent)] text-white" aria-hidden>
          <Icon icon={Bus01Icon} size={16} strokeWidth={2} />
        </span>
        <span className="text-[15px] font-bold tracking-tight">AdanaBus</span>
      </div>
    </div>
  )
}

/** Theme, my location and zoom, on the trailing edge of the map. Clear glass: it bends the map. */
function MapControls({ desktop, bottom }: { desktop: boolean; bottom: number }) {
  const theme = useTheme()
  const geo = useGeo()
  const { map, traffic } = useApp()

  const locate = () => {
    if (geo.position) map()?.flyTo(geo.position, 16)
    else startLocation()
  }

  return (
    <>
      <div className="absolute right-4 z-10 flex flex-col items-end gap-3" style={{ top: desktop ? 16 : 'max(12px, env(safe-area-inset-top))' }}>
        <GlassButton
          aria-label={theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç'}
          className="w-10 !px-0"
          onClick={(e) => toggleTheme(e.currentTarget)}
          icon={<Icon icon={theme === 'dark' ? Sun03Icon : Moon02Icon} />}
        />
        <GlassButton
          aria-label={traffic ? 'Trafik katmanını gizle' : 'Trafik katmanını göster'}
          aria-pressed={traffic}
          className={`w-10 !px-0 ${traffic ? 'text-red-500' : ''}`}
          onClick={() => setTraffic(!traffic)}
          icon={<Icon icon={TrafficLightIcon} />}
        />
      </div>
      <div className="absolute right-4 z-10 flex flex-col items-end gap-3 transition-[bottom] duration-300" style={{ bottom }}>
        {desktop && (
          <GlassButtonGroup aria-label="Yakınlaştırma" orientation="vertical" material="clear">
            <GlassButtonGroupItem aria-label="Yakınlaştır" onClick={() => map()?.map.zoomIn()}>
              <Icon icon={PlusSignIcon} />
            </GlassButtonGroupItem>
            <GlassButtonGroupItem aria-label="Uzaklaştır" onClick={() => map()?.map.zoomOut()}>
              <Icon icon={MinusSignIcon} />
            </GlassButtonGroupItem>
          </GlassButtonGroup>
        )}
        <GlassButton
          aria-label="Konumuma git"
          className={`w-10 !px-0 ${geo.status === 'on' ? 'text-[var(--accent)]' : ''}`}
          onClick={locate}
          icon={<Icon icon={Gps01Icon} />}
        />
      </div>
    </>
  )
}

