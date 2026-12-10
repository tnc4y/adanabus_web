// The map: MapLibre GL with free OpenFreeMap vector tiles (no API key, no usage limits).
// Imperative on purpose: the React side tells it what to show, it keeps the layers and the
// moving bus markers in sync and animates them.

import type { FeatureCollection, LineString } from 'geojson'
import { AttributionControl, Map as MlMap, Marker, setWorkerUrl, type GeoJSONSource, type LngLatLike } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre finds its worker next to its own file; bundlers move that file, so say where it is.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'

import { headingDelta, pointAt, polyline, slice, type LatLng, type Polyline } from '@/lib/geo'
import type { Phase, TrafficLevel, TrafficPiece, VehicleState } from '@/lib/types'

export type MapTheme = 'light' | 'dark'

const STYLES: Record<MapTheme, string> = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
}

setWorkerUrl(workerUrl)

export const ADANA: LatLng = { lat: 37.0, lng: 35.3213 }

export type MapStop = { id: string; name: string; lat: number; lng: number; color?: string; passed?: boolean; /** Background stop: only drawn when zoomed in. */ minor?: boolean }

export type MapVehicle = {
  id: string
  route: string
  lat: number
  lng: number
  /** Null when the direction is not known: the marker then shows no nose. */
  heading: number | null
  state: VehicleState
  /** What the bus is doing (terminal, stuck, leaving…): drawn as a ring or faded. */
  phase?: Phase
  speedKmh: number | null
  along?: number | null
  color: string
}

export type MapLine = {
  key: string
  color: string
  shape: [number, number][]
  /** Highlight from this distance to that one (the selected bus's way to a stop). */
  ahead?: { from: number; to: number } | null
  /** Slow stretches on the line, drawn over it in traffic colours. */
  traffic?: TrafficPiece[] | null
}

/** A planned journey: rides in their line colour, walks dashed, start and end pins. */
export type MapPlan = {
  key: string
  legs: { kind: 'walk' | 'bus'; color: string; coords: [number, number][] }[]
  from: LatLng
  to: LatLng
}

export const TRAFFIC_COLORS: Record<TrafficLevel, string> = { 0: '#22c55e', 1: '#f59e0b', 2: '#ef4444', 3: '#991b1b' }

type Callbacks = {
  onStop?: (id: string) => void
  onVehicle?: (id: string) => void
  onMapClick?: (p: LatLng) => void
}

type MarkerState = {
  marker: Marker
  el: HTMLDivElement
  rot: HTMLDivElement
  label: HTMLSpanElement
  speed: HTMLDivElement
  shown: LatLng
  along: number | null
  rotation: number
  anim: { from: LatLng; to: LatLng; fromAlong: number | null; toAlong: number | null; start: number; duration: number } | null
  data: MapVehicle
}

const empty: FeatureCollection = { type: 'FeatureCollection', features: [] }

export class TransitMap {
  map: MlMap
  private theme: MapTheme
  private cb: Callbacks
  private markers = new Map<string, MarkerState>()
  private line: MapLine | null = null
  private linePoly: Polyline | null = null
  private stops: MapStop[] = []
  private selectedStop: string | null = null
  private selectedVehicle: string | null = null
  private stopMarker: Marker | null = null
  private userMarker: Marker | null = null
  private raf = 0
  private ready = false
  private cityTraffic: FeatureCollection<LineString> | null = null
  private tilesUrl: string | null = null
  private plan: MapPlan | null = null
  private planPins: Marker[] = []
  private picking = false

  constructor(container: HTMLElement, theme: MapTheme, cb: Callbacks) {
    this.theme = theme
    this.cb = cb
    this.map = new MlMap({
      container,
      style: STYLES[theme],
      center: [ADANA.lng, ADANA.lat],
      zoom: 12.4,
      minZoom: 9,
      maxZoom: 19,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      // Keeps the drawn frame readable, so Liquid Glass controls can bend the map behind them.
      canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
      maxBounds: [
        [34.2, 36.3],
        [36.6, 37.8],
      ],
    })
    this.map.touchZoomRotate.disableRotation()
    this.map.addControl(new AttributionControl({ compact: true }), 'bottom-right')
    this.map.on('style.load', () => {
      this.ready = true
      this.ensureLayers()
      this.renderLine()
      this.renderStops()
      this.renderTraffic()
      this.renderPlan()
    })
    this.map.on('click', (e) => {
      const hits = this.map.queryRenderedFeatures(e.point, { layers: this.ready ? ['stops-hit'] : [] })
      const id = hits[0]?.properties?.id
      if (id) this.cb.onStop?.(String(id))
      else this.cb.onMapClick?.({ lat: e.lngLat.lat, lng: e.lngLat.lng })
    })
    this.map.on('mousemove', 'stops-hit', () => (this.map.getCanvas().style.cursor = 'pointer'))
    this.map.on('mouseleave', 'stops-hit', () => (this.map.getCanvas().style.cursor = this.picking ? 'crosshair' : ''))
    this.map.on('zoom', () => this.updateMarkerScale())
    this.tick = this.tick.bind(this)
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    this.map.remove()
  }

  setCallbacks(cb: Callbacks) {
    this.cb = cb
  }

  setTheme(theme: MapTheme) {
    if (theme === this.theme) return
    this.theme = theme
    this.ready = false
    this.map.setStyle(STYLES[theme], { diff: false })
  }

  setPadding(padding: { top: number; bottom: number; left: number; right: number }) {
    this.map.setPadding(padding)
  }

  // ── Layers ────────────────────────────────────────────────────────────────

  private ensureLayers() {
    const m = this.map
    if (!m.hasImage('route-arrow')) m.addImage('route-arrow', arrowImage(), { pixelRatio: 2 })
    if (!m.getSource('route')) m.addSource('route', { type: 'geojson', data: empty })
    if (!m.getSource('route-ahead')) m.addSource('route-ahead', { type: 'geojson', data: empty })
    if (!m.getSource('stops')) m.addSource('stops', { type: 'geojson', data: empty })
    if (!m.getSource('city-traffic')) m.addSource('city-traffic', { type: 'geojson', data: empty })
    if (!m.getSource('route-traffic')) m.addSource('route-traffic', { type: 'geojson', data: empty })
    if (!m.getSource('plan')) m.addSource('plan', { type: 'geojson', data: empty })
    const dark = this.theme === 'dark'
    const casing = dark ? '#0b0d12' : '#ffffff'
    if (!m.getLayer('city-traffic')) {
      // Street speeds measured by the buses themselves, under everything else.
      m.addLayer({
        id: 'city-traffic',
        type: 'line',
        source: 'city-traffic',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['match', ['get', 'level'], 0, TRAFFIC_COLORS[0], 1, TRAFFIC_COLORS[1], 2, TRAFFIC_COLORS[2], TRAFFIC_COLORS[3]],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.6, 14, 4, 17, 7],
          'line-opacity': dark ? 0.85 : 0.75,
        },
      })
    }
    if (!m.getLayer('route-casing')) {
      m.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': casing, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 5, 15, 11, 18, 16], 'line-opacity': 0.9 },
      })
      m.addLayer({
        id: 'route-line',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 15, 6, 18, 10],
          'line-opacity': ['case', ['boolean', ['get', 'dim'], false], 0.45, 1],
        },
      })
      m.addLayer({
        id: 'route-traffic',
        type: 'line',
        source: 'route-traffic',
        layout: { 'line-cap': 'butt', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 15, 6, 18, 10],
        },
      })
      m.addLayer({
        id: 'route-ahead',
        type: 'line',
        source: 'route-ahead',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 4, 15, 9, 18, 14] },
      })
      m.addLayer({
        id: 'route-arrows',
        type: 'symbol',
        source: 'route',
        minzoom: 12.5,
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': 90,
          'icon-image': 'route-arrow',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.55, 17, 0.9],
          'icon-allow-overlap': true,
          'icon-rotation-alignment': 'map',
        },
      })
    }
    if (!m.getLayer('plan-walk')) {
      m.addLayer({
        id: 'plan-casing',
        type: 'line',
        source: 'plan',
        filter: ['==', ['get', 'kind'], 'bus'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': casing, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 6, 15, 12, 18, 17] },
      })
      m.addLayer({
        id: 'plan-bus',
        type: 'line',
        source: 'plan',
        filter: ['==', ['get', 'kind'], 'bus'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3.5, 15, 7, 18, 11] },
      })
      m.addLayer({
        id: 'plan-walk',
        type: 'line',
        source: 'plan',
        filter: ['==', ['get', 'kind'], 'walk'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': dark ? '#c7cdd9' : '#4b5563', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2, 15, 3.5, 18, 5], 'line-dasharray': [0.1, 2] },
      })
    }
    if (!m.getLayer('stops-circle')) {
      m.addLayer({
        id: 'stops-circle',
        type: 'circle',
        source: 'stops',
        paint: {
          // Background (minor) stops appear only from street level; the others always show.
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, ['case', ['boolean', ['get', 'minor'], false], 0, 1.2], 12.8, ['case', ['boolean', ['get', 'minor'], false], 0, 3], 13.6, ['case', ['boolean', ['get', 'minor'], false], 0, 4.2], 14.6, ['case', ['boolean', ['get', 'minor'], false], 3.6, 4.8], 17, 7.5],
          'circle-color': dark ? '#1b1f29' : '#ffffff',
          'circle-stroke-color': ['coalesce', ['get', 'color'], dark ? '#9aa4b8' : '#5b6475'],
          'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, 0.8, 13, 1.8, 15, 2.5, 17, 3],
          'circle-opacity': ['case', ['boolean', ['get', 'passed'], false], 0.55, 1],
          'circle-stroke-opacity': ['case', ['boolean', ['get', 'passed'], false], 0.45, 1],
        },
      })
      m.addLayer({
        id: 'stops-label',
        type: 'symbol',
        source: 'stops',
        minzoom: 15.2,
        filter: ['!', ['boolean', ['get', 'minor'], false]],
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Regular'],
          'text-size': 11.5,
          'text-offset': [0, 1.1],
          'text-anchor': 'top',
          'text-max-width': 9,
          'text-optional': true,
        },
        paint: {
          'text-color': dark ? '#d7dce6' : '#2b3240',
          'text-halo-color': dark ? '#0b0d12' : '#ffffff',
          'text-halo-width': 1.4,
        },
      })
      // A wider invisible circle, so stops are easy to hit with a finger.
      m.addLayer({
        id: 'stops-hit',
        type: 'circle',
        source: 'stops',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 13.5, ['case', ['boolean', ['get', 'minor'], false], 0, 14], 14.5, 14],
          'circle-color': '#000',
          'circle-opacity': 0,
        },
      })
    }
  }

  // ── Route line ────────────────────────────────────────────────────────────

  setLine(line: MapLine | null) {
    const changed = line?.key !== this.line?.key
    this.line = line
    if (changed) this.linePoly = line ? polyline(line.shape.map(([lng, lat]) => ({ lat, lng }))) : null
    this.renderLine()
  }

  private renderLine() {
    if (!this.ready) return
    const src = this.map.getSource('route') as GeoJSONSource | undefined
    const ahead = this.map.getSource('route-ahead') as GeoJSONSource | undefined
    if (!src || !ahead) return
    const line = this.line
    if (!line || line.shape.length < 2) {
      src.setData(empty)
      ahead.setData(empty)
      this.renderLineTraffic()
      return
    }
    src.setData({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: { color: line.color, dim: !!line.ahead }, geometry: { type: 'LineString', coordinates: line.shape } }],
    })
    this.renderLineTraffic()
    if (line.ahead && this.linePoly) {
      const part = slice(this.linePoly, line.ahead.from, line.ahead.to)
      ahead.setData({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', properties: { color: line.color }, geometry: { type: 'LineString', coordinates: part.map((p) => [p.lng, p.lat]) } }],
      })
    } else ahead.setData(empty)
  }

  private renderLineTraffic() {
    const src = this.map.getSource('route-traffic') as GeoJSONSource | undefined
    if (!src) return
    const pieces = this.line?.traffic?.filter((p) => p.level >= 1) ?? []
    if (!this.linePoly || !pieces.length) {
      src.setData(empty)
      return
    }
    src.setData({
      type: 'FeatureCollection',
      features: pieces.map((p) => ({
        type: 'Feature',
        properties: { color: TRAFFIC_COLORS[p.level] },
        geometry: { type: 'LineString', coordinates: slice(this.linePoly!, p.from, p.to).map((q) => [q.lng, q.lat]) },
      })),
    })
  }

  // ── Traffic ───────────────────────────────────────────────────────────────

  /** The city-wide street speeds (null hides them). */
  setCityTraffic(fc: FeatureCollection<LineString> | null) {
    this.cityTraffic = fc
    this.renderTraffic()
  }

  /** An optional raster traffic layer (TomTom), below everything we draw. */
  setTrafficTiles(url: string | null) {
    if (url === this.tilesUrl) return
    this.tilesUrl = url
    this.renderTraffic()
  }

  private renderTraffic() {
    if (!this.ready) return
    const m = this.map
    ;(m.getSource('city-traffic') as GeoJSONSource | undefined)?.setData(this.cityTraffic ?? empty)
    const want = this.tilesUrl
    const has = m.getSource('traffic-tiles')
    if (has && (!want || (has as unknown as { tiles?: string[] }).tiles?.[0] !== want)) {
      if (m.getLayer('traffic-tiles')) m.removeLayer('traffic-tiles')
      m.removeSource('traffic-tiles')
    }
    if (want && !m.getSource('traffic-tiles')) {
      m.addSource('traffic-tiles', { type: 'raster', tiles: [want], tileSize: 256, attribution: '© TomTom' })
      m.addLayer({ id: 'traffic-tiles', type: 'raster', source: 'traffic-tiles', paint: { 'raster-opacity': 0.85 } }, 'city-traffic')
    }
  }

  // ── Planned journey ───────────────────────────────────────────────────────

  setPlan(plan: MapPlan | null) {
    if (plan?.key === this.plan?.key) return
    this.plan = plan
    this.renderPlan()
  }

  private renderPlan() {
    if (!this.ready) return
    const src = this.map.getSource('plan') as GeoJSONSource | undefined
    for (const pin of this.planPins) pin.remove()
    this.planPins = []
    const plan = this.plan
    if (!src) return
    if (!plan) {
      src.setData(empty)
      return
    }
    src.setData({
      type: 'FeatureCollection',
      features: plan.legs.map((l) => ({ type: 'Feature', properties: { kind: l.kind, color: l.color }, geometry: { type: 'LineString', coordinates: l.coords } })),
    })
    for (const [p, label] of [
      [plan.from, 'A'],
      [plan.to, 'B'],
    ] as const) {
      const el = document.createElement('div')
      el.className = 'plan-pin'
      el.dataset.end = label
      el.innerHTML = `<span>${label}</span>`
      this.planPins.push(new Marker({ element: el, anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(this.map))
    }
  }

  /** While picking, a tap on the map chooses a point (the cursor shows it). */
  setPicking(on: boolean) {
    this.picking = on
    this.map.getCanvas().style.cursor = on ? 'crosshair' : ''
  }

  /** Frames a route shape (or the line on the map, when none is given). */
  fitLine(shape: [number, number][] | null = this.line?.shape ?? null, animate = true) {
    if (!shape || shape.length < 2) return
    let minLng = Infinity
    let minLat = Infinity
    let maxLng = -Infinity
    let maxLat = -Infinity
    for (const [lng, lat] of shape) {
      minLng = Math.min(minLng, lng)
      maxLng = Math.max(maxLng, lng)
      minLat = Math.min(minLat, lat)
      maxLat = Math.max(maxLat, lat)
    }
    this.map.fitBounds(
      [
        [minLng, minLat],
        [maxLng, maxLat],
      ],
      { padding: 48, duration: animate ? 900 : 0, maxZoom: 15.5 },
    )
  }

  /** Frames a list of [lng, lat] coordinates. */
  fitCoords(coords: [number, number][], maxZoom = 16) {
    if (coords.length === 0) return
    this.fitPoints(
      coords.map(([lng, lat]) => ({ lat, lng })),
      maxZoom,
    )
  }

  fitPoints(points: LatLng[], maxZoom = 16) {
    if (points.length === 0) return
    if (points.length === 1) {
      this.flyTo(points[0], Math.min(maxZoom, 16))
      return
    }
    const lngs = points.map((p) => p.lng)
    const lats = points.map((p) => p.lat)
    this.map.fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      { padding: 64, duration: 900, maxZoom },
    )
  }

  flyTo(p: LatLng, zoom?: number) {
    this.map.easeTo({ center: [p.lng, p.lat], zoom: zoom ?? Math.max(this.map.getZoom(), 15), duration: 800 })
  }

  // ── Stops ─────────────────────────────────────────────────────────────────

  setStops(stops: MapStop[], selected: string | null = null) {
    this.stops = stops
    this.selectedStop = selected
    this.renderStops()
  }

  private renderStops() {
    if (!this.ready) return
    const src = this.map.getSource('stops') as GeoJSONSource | undefined
    if (!src) return
    src.setData({
      type: 'FeatureCollection',
      features: this.stops.map((s) => ({
        type: 'Feature',
        properties: { id: s.id, name: s.name, color: s.color ?? null, passed: !!s.passed, minor: !!s.minor },
        geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
      })),
    })
    const sel = this.stops.find((s) => s.id === this.selectedStop) ?? null
    this.setSelectedStopMarker(sel)
  }

  setSelectedStopMarker(stop: { lat: number; lng: number; color?: string } | null) {
    if (!stop) {
      this.stopMarker?.remove()
      this.stopMarker = null
      return
    }
    if (!this.stopMarker) {
      const el = document.createElement('div')
      el.className = 'stop-pin'
      el.innerHTML = '<span class="stop-pin-pulse"></span><span class="stop-pin-dot"></span>'
      this.stopMarker = new Marker({ element: el }).setLngLat([stop.lng, stop.lat]).addTo(this.map)
    }
    this.stopMarker.setLngLat([stop.lng, stop.lat])
    this.stopMarker.getElement().style.setProperty('--c', stop.color ?? 'var(--accent)')
  }

  // ── User location ─────────────────────────────────────────────────────────

  setUser(p: { lat: number; lng: number; accuracy: number } | null) {
    if (!p) {
      this.userMarker?.remove()
      this.userMarker = null
      return
    }
    if (!this.userMarker) {
      const el = document.createElement('div')
      el.className = 'user-dot'
      el.innerHTML = '<span class="user-dot-halo"></span><span class="user-dot-core"></span>'
      this.userMarker = new Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(this.map)
    }
    this.userMarker.setLngLat([p.lng, p.lat])
  }

  // ── Vehicles ──────────────────────────────────────────────────────────────

  setVehicles(vehicles: MapVehicle[], selected: string | null = null) {
    this.selectedVehicle = selected
    const seen = new Set<string>()
    const now = performance.now()
    for (const v of vehicles) {
      seen.add(v.id)
      const existing = this.markers.get(v.id)
      if (!existing) {
        this.markers.set(v.id, this.createMarker(v))
        continue
      }
      existing.data = v
      this.paintMarker(existing)
      const moved = Math.abs(existing.shown.lat - v.lat) + Math.abs(existing.shown.lng - v.lng) > 1e-7
      if (moved) {
        // Glide to the new fix: along the route when we can, so it follows the street.
        const canFollow =
          this.linePoly && existing.along !== null && v.along !== null && v.along !== undefined && v.along >= existing.along && v.along - existing.along < 2500
        existing.anim = {
          from: { ...existing.shown },
          to: { lat: v.lat, lng: v.lng },
          fromAlong: canFollow ? existing.along : null,
          toAlong: canFollow ? (v.along ?? null) : null,
          start: now,
          duration: 1600,
        }
      }
      existing.along = v.along ?? null
    }
    for (const [id, m] of this.markers) {
      if (!seen.has(id)) {
        m.marker.remove()
        this.markers.delete(id)
      }
    }
    cancelAnimationFrame(this.raf)
    this.raf = requestAnimationFrame(this.tick)
  }

  private createMarker(v: MapVehicle): MarkerState {
    const el = document.createElement('div')
    el.className = 'bus'
    el.setAttribute('role', 'button')
    el.setAttribute('tabindex', '0')
    const rot = document.createElement('div')
    rot.className = 'bus-rot'
    rot.innerHTML = '<span class="bus-nose"></span>'
    const body = document.createElement('div')
    body.className = 'bus-body'
    const label = document.createElement('span')
    body.appendChild(label)
    const speed = document.createElement('div')
    speed.className = 'bus-speed'
    el.append(rot, body, speed)
    el.addEventListener('click', (e) => {
      e.stopPropagation()
      this.cb.onVehicle?.(el.dataset.id ?? '')
    })
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') this.cb.onVehicle?.(el.dataset.id ?? '')
    })
    const marker = new Marker({ element: el }).setLngLat([v.lng, v.lat]).addTo(this.map)
    const state: MarkerState = {
      marker,
      el,
      rot,
      label,
      speed,
      shown: { lat: v.lat, lng: v.lng },
      along: v.along ?? null,
      rotation: v.heading ?? 0,
      anim: null,
      data: v,
    }
    this.paintMarker(state)
    this.updateMarkerScale()
    return state
  }

  private paintMarker(m: MarkerState) {
    const v = m.data
    m.el.dataset.id = v.id
    m.el.dataset.state = v.state
    m.el.dataset.phase = v.phase ?? ''
    m.el.dataset.selected = String(v.id === this.selectedVehicle)
    m.el.style.setProperty('--c', v.color)
    m.el.style.zIndex = v.id === this.selectedVehicle ? '5' : '1'
    m.el.setAttribute('aria-label', `${v.route} numaralı otobüs`)
    m.label.textContent = v.route
    m.el.dataset.long = String(v.route.length > 3)
    m.speed.textContent = v.speedKmh !== null ? `${v.speedKmh} km/sa` : ''
    m.rot.hidden = v.heading === null
    if (v.heading !== null) {
      // Turn the shortest way round, so 350° → 10° does not spin backwards.
      m.rotation += headingDelta(m.rotation, v.heading)
      m.rot.style.transform = `rotate(${m.rotation}deg)`
    }
  }

  private updateMarkerScale() {
    const z = this.map.getZoom()
    const scale = z < 11.5 ? 0.62 : z < 13 ? 0.78 : z < 14.5 ? 0.9 : 1
    this.map.getContainer().style.setProperty('--bus-scale', String(scale))
  }

  private tick(now: number) {
    let running = false
    for (const m of this.markers.values()) {
      const a = m.anim
      if (!a) continue
      const t = Math.min(1, (now - a.start) / a.duration)
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2 // ease-in-out cubic
      let p: LatLng
      if (a.fromAlong !== null && a.toAlong !== null && this.linePoly) {
        p = pointAt(this.linePoly, a.fromAlong + (a.toAlong - a.fromAlong) * e).point
        // Settle exactly on the reported fix at the end (it may sit a few metres off the shape).
        if (t === 1) p = a.to
      } else {
        p = { lat: a.from.lat + (a.to.lat - a.from.lat) * e, lng: a.from.lng + (a.to.lng - a.from.lng) * e }
      }
      m.shown = p
      m.marker.setLngLat([p.lng, p.lat] as LngLatLike)
      if (t >= 1) m.anim = null
      else running = true
    }
    if (running) this.raf = requestAnimationFrame(this.tick)
  }
}

/** A white chevron pointing along the line (drawn once, 2× for sharpness). */
function arrowImage(): ImageData {
  const size = 24
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')!
  ctx.strokeStyle = 'rgba(255,255,255,0.95)'
  ctx.lineWidth = 3.2
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(8, 6)
  ctx.lineTo(15, 12)
  ctx.lineTo(8, 18)
  ctx.stroke()
  return ctx.getImageData(0, 0, size, size)
}
