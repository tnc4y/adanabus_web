// Turkish wall-clock time, whatever time zone the server runs in.
// Türkiye is on UTC+3 all year (no daylight saving since 2016), so a fixed offset is exact.

const OFFSET = 3 * 3600_000
const DAY = 86_400_000

export type DayType = 0 | 1 | 2 // weekday, Saturday, Sunday

export function trClock(t: number) {
  const d = new Date(t + OFFSET)
  const weekday = d.getUTCDay()
  const minutes = d.getUTCHours() * 60 + d.getUTCMinutes()
  return {
    weekday,
    minutes,
    hour: d.getUTCHours(),
    dayType: (weekday === 0 ? 2 : weekday === 6 ? 1 : 0) as DayType,
    /** Epoch ms of local midnight that starts this day. */
    midnight: t - ((t + OFFSET) % DAY),
    date: d.toISOString().slice(0, 10),
  }
}

export const scheduleDay = (t: number): 'weekday' | 'saturday' | 'sunday' => (['weekday', 'saturday', 'sunday'] as const)[trClock(t).dayType]

/** "HH:MM" on the local day of `t`, as epoch ms. */
export function atClock(t: number, hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return trClock(t).midnight + (h * 60 + m) * 60_000
}

export function clockLabel(t: number): string {
  const d = new Date(t + OFFSET)
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}
