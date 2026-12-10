import { useSyncExternalStore } from 'react'

export type FavStop = { id: string; name: string; lat: number; lng: number }
export type FavLine = { code: string; dir: string; name: string }
type Favorites = { stops: FavStop[]; lines: FavLine[] }

const KEY = 'adanabus:favorites:v1'
const listeners = new Set<() => void>()
let state: Favorites = read()

function read(): Favorites {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Favorites>
      return { stops: parsed.stops ?? [], lines: parsed.lines ?? [] }
    }
  } catch {
    // storage unavailable
  }
  return { stops: [], lines: [] }
}

function write(next: Favorites) {
  state = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // storage unavailable: keep in memory
  }
  listeners.forEach((l) => l())
}

window.addEventListener('storage', (e) => {
  if (e.key === KEY) {
    state = read()
    listeners.forEach((l) => l())
  }
})

export function useFavorites() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

export const favorites = {
  hasStop: (id: string) => state.stops.some((s) => s.id === id),
  hasLine: (code: string, dir: string) => state.lines.some((l) => l.code === code && l.dir === dir),
  toggleStop(stop: FavStop) {
    const has = state.stops.some((s) => s.id === stop.id)
    write({ ...state, stops: has ? state.stops.filter((s) => s.id !== stop.id) : [stop, ...state.stops] })
    return !has
  },
  toggleLine(line: FavLine) {
    const has = state.lines.some((l) => l.code === line.code && l.dir === line.dir)
    write({
      ...state,
      lines: has ? state.lines.filter((l) => !(l.code === line.code && l.dir === line.dir)) : [line, ...state.lines],
    })
    return !has
  },
}
