import type { Phase, Schedule, TrafficLevel, VehicleState } from './types'

const nf1 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 })

export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`
  return `${nf1.format(m / 1000)} km`
}

/** Walking minutes at a relaxed 80 m/min (4.8 km/h). */
export function walkMinutes(m: number): number {
  return Math.max(1, Math.round((m * 1.25) / 80))
}

export function formatEta(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '—'
  if (seconds < 45) return 'Geliyor'
  const min = Math.round(seconds / 60)
  if (min < 60) return `${min} dk`
  return `${Math.floor(min / 60)} sa ${min % 60} dk`
}

export function formatMinutes(min: number | null): string {
  if (min === null) return '—'
  if (min <= 0) return 'Geliyor'
  if (min < 60) return `${min} dk`
  return `${Math.floor(min / 60)} sa ${min % 60} dk`
}

export function formatSpeed(kmh: number | null): string {
  if (kmh === null) return '— km/sa'
  return `${Math.round(kmh)} km/sa`
}

export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000))
  if (s < 5) return 'şimdi'
  if (s < 60) return `${s} sn önce`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} dk önce`
  return `${Math.round(m / 60)} sa önce`
}

export function compass(deg: number): string {
  const names = ['K', 'KD', 'D', 'GD', 'G', 'GB', 'B', 'KB']
  return names[Math.round((((deg % 360) + 360) % 360) / 45) % 8]
}

export const STATE_LABEL: Record<VehicleState, string> = {
  moving: 'Hareket halinde',
  slow: 'Yavaş ilerliyor',
  stopped: 'Duruyor',
  atStop: 'Durakta',
  stale: 'Sinyal eski',
  offRoute: 'Güzergâh dışında',
}

export function todaySchedule(schedule: Schedule, now = new Date()): string[] {
  const d = now.getDay()
  return d === 0 ? schedule.sunday : d === 6 ? schedule.saturday : schedule.weekday
}

export function dayKey(now = new Date()): keyof Schedule {
  const d = now.getDay()
  return d === 0 ? 'sunday' : d === 6 ? 'saturday' : 'weekday'
}

export function nextDeparture(times: string[], now = new Date()): { time: string; inMinutes: number } | null {
  const nowMin = now.getHours() * 60 + now.getMinutes()
  for (const t of times) {
    const [h, m] = t.split(':').map(Number)
    const min = h * 60 + m
    if (min >= nowMin) return { time: t, inMinutes: min - nowMin }
  }
  return null
}

/** Title-cases an upper-case Turkish stop name: "BALCALI PERON" → "Balcalı Peron". */
export function prettyName(name: string): string {
  if (!name) return name
  const letters = name.replace(/[^A-Za-zÇĞİÖŞÜçğıöşü]/g, '')
  if (letters && letters !== letters.toLocaleUpperCase('tr-TR')) return name
  return name
    .toLocaleLowerCase('tr-TR')
    .replace(/(^|[\s\-(/.])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toLocaleUpperCase('tr-TR'))
    .replace(/\b(Sk|Cd|Bulv|Mah)\b\.?/g, (w) => w)
}

export const PHASE_LABEL: Record<Phase, string> = {
  service: 'Seferde',
  terminal: 'İlk durakta bekliyor',
  arrived: 'Son durağa vardı',
  jam: 'Yoğun trafikte',
  stuck: 'Duruyor',
  offRoute: 'Güzergâh dışında',
  leaving: 'Seferden ayrıldı',
  lost: 'Sinyal yok',
}

/** Short label for a badge. */
export const PHASE_SHORT: Record<Phase, string> = {
  service: 'Seferde',
  terminal: 'Kalkış bekliyor',
  arrived: 'Vardı',
  jam: 'Trafikte',
  stuck: 'Takıldı',
  offRoute: 'Güzergâh dışı',
  leaving: 'Ayrıldı',
  lost: 'Sinyal yok',
}

export const PHASE_TONE: Record<Phase, string> = {
  service: 'bg-emerald-500/14 text-emerald-700 dark:text-emerald-300',
  terminal: 'bg-sky-500/14 text-sky-700 dark:text-sky-300',
  arrived: 'bg-neutral-500/14 text-neutral-600 dark:text-neutral-400',
  jam: 'bg-amber-500/18 text-amber-700 dark:text-amber-300',
  stuck: 'bg-red-500/14 text-red-700 dark:text-red-300',
  offRoute: 'bg-orange-500/14 text-orange-700 dark:text-orange-300',
  leaving: 'bg-neutral-500/16 text-neutral-700 dark:text-neutral-300',
  lost: 'bg-neutral-500/14 text-neutral-600 dark:text-neutral-400',
}

/** Phases where people should not count on the bus coming. */
export const UNRELIABLE: Phase[] = ['leaving', 'lost']

export const TRAFFIC_LABEL: Record<TrafficLevel, string> = { 0: 'Akıcı', 1: 'Orta', 2: 'Yoğun', 3: 'Çok yoğun' }
export const TRAFFIC_COLOR: Record<TrafficLevel, string> = { 0: '#22c55e', 1: '#f59e0b', 2: '#ef4444', 3: '#991b1b' }

/** "23:41" for an epoch time, in the browser's (Turkish) time. */
export function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
}

/** Whole minutes from now until `ms` (0 when it is now or past). */
export function minutesUntil(ms: number, now = Date.now()): number {
  return Math.max(0, Math.round((ms - now) / 60_000))
}

/** "12 dk" / "1 sa 5 dk" for a span of minutes. */
export function span(min: number): string {
  const m = Math.max(0, Math.round(min))
  if (m < 60) return `${m} dk`
  return `${Math.floor(m / 60)} sa${m % 60 ? ` ${m % 60} dk` : ''}`
}
