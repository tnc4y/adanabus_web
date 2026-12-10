// Place search for "Nasıl giderim?": Photon (photon.komoot.io), the free OpenStreetMap
// geocoder built for search-as-you-type. Results are limited to the Adana area and
// biased towards the city centre (never towards the user's own position, which is
// not sent anywhere).

import type { Place } from '../src/lib/types.ts'
import { platform } from './platform.ts'

const ENDPOINT = 'https://photon.komoot.io/api/'
const BBOX = '34.95,36.75,35.75,37.25' // minLon,minLat,maxLon,maxLat
const CENTER = { lat: 37.0, lng: 35.3213 }
const cache = new Map<string, { at: number; value: Place[] }>()

type PhotonFeature = {
  geometry: { coordinates: [number, number] }
  properties: {
    name?: string
    street?: string
    housenumber?: string
    district?: string
    locality?: string
    city?: string
    county?: string
    osm_value?: string
  }
}

export async function geocode(query: string): Promise<Place[]> {
  const q = query.trim().replace(/\s+/g, ' ').slice(0, 80)
  if (q.length < 2) return []
  const key = q.toLocaleLowerCase('tr-TR')
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < 24 * 3600_000) return hit.value

  const url = new URL(ENDPOINT)
  url.search = new URLSearchParams({ q, limit: '10', bbox: BBOX, lat: String(CENTER.lat), lon: String(CENTER.lng) }).toString()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  let json: { features?: PhotonFeature[] }
  try {
    const ua = platform().userAgent
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json', ...(ua ? { 'User-Agent': ua } : {}) } })
    if (!res.ok) throw new Error(`Adres araması yapılamadı (${res.status})`)
    json = (await res.json()) as { features?: PhotonFeature[] }
  } finally {
    clearTimeout(timer)
  }

  const seen = new Set<string>()
  const out: Place[] = []
  for (const f of json.features ?? []) {
    const [lng, lat] = f.geometry?.coordinates ?? []
    if (typeof lat !== 'number' || typeof lng !== 'number') continue
    const p = f.properties ?? {}
    const name = p.name || [p.street, p.housenumber].filter(Boolean).join(' ')
    if (!name) continue
    const detail = [p.name && p.street ? `${p.street}${p.housenumber ? ` ${p.housenumber}` : ''}` : '', p.district || p.locality, p.county || p.city].filter(Boolean).join(', ')
    const id = `${name}|${lat.toFixed(3)}|${lng.toFixed(3)}`
    if (seen.has(id)) continue
    seen.add(id)
    out.push({ name, detail, lat, lng, kind: 'place' })
    if (out.length >= 6) break
  }
  if (cache.size > 500) cache.delete(cache.keys().next().value!)
  cache.set(key, { at: Date.now(), value: out })
  return out
}
