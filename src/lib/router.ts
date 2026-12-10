import { useSyncExternalStore } from 'react'

export type Route =
  | { name: 'nearby' }
  | { name: 'lines' }
  | { name: 'favorites' }
  | { name: 'line'; code: string; dir: '0' | '1'; vehicle?: string; stop?: string }
  | { name: 'stop'; id: string }
  | { name: 'ride'; code: string; dir: '0' | '1'; vehicle: string; stop?: string }
  | { name: 'plan'; from?: string; to?: string }

export function parse(hash: string): Route {
  const [pathPart, query = ''] = hash.replace(/^#/, '').split('?')
  const parts = pathPart.split('/').filter(Boolean).map(decodeURIComponent)
  const q = new URLSearchParams(query)
  switch (parts[0]) {
    case 'hatlar':
      return { name: 'lines' }
    case 'favoriler':
      return { name: 'favorites' }
    case 'hat':
      if (parts[1]) {
        return {
          name: 'line',
          code: parts[1],
          dir: parts[2] === '1' ? '1' : '0',
          vehicle: q.get('arac') ?? undefined,
          stop: q.get('durak') ?? undefined,
        }
      }
      return { name: 'lines' }
    case 'durak':
      if (parts[1]) return { name: 'stop', id: parts[1] }
      return { name: 'nearby' }
    case 'yolculuk':
      if (parts[1] && parts[3]) return { name: 'ride', code: parts[1], dir: parts[2] === '1' ? '1' : '0', vehicle: parts[3], stop: q.get('durak') ?? undefined }
      return { name: 'nearby' }
    case 'rota':
      return { name: 'plan', from: q.get('nereden') ?? undefined, to: q.get('nereye') ?? undefined }
    default:
      return { name: 'nearby' }
  }
}

export function href(route: Route): string {
  switch (route.name) {
    case 'nearby':
      return '#/'
    case 'lines':
      return '#/hatlar'
    case 'favorites':
      return '#/favoriler'
    case 'stop':
      return `#/durak/${encodeURIComponent(route.id)}`
    case 'ride':
      return `#/yolculuk/${encodeURIComponent(route.code)}/${route.dir}/${encodeURIComponent(route.vehicle)}${route.stop ? `?durak=${encodeURIComponent(route.stop)}` : ''}`
    case 'plan': {
      const q = new URLSearchParams()
      if (route.from) q.set('nereden', route.from)
      if (route.to) q.set('nereye', route.to)
      const qs = q.toString()
      return `#/rota${qs ? `?${qs}` : ''}`
    }
    case 'line': {
      const q = new URLSearchParams()
      if (route.vehicle) q.set('arac', route.vehicle)
      if (route.stop) q.set('durak', route.stop)
      const qs = q.toString()
      return `#/hat/${encodeURIComponent(route.code)}/${route.dir}${qs ? `?${qs}` : ''}`
    }
  }
}

let current = parse(location.hash)
const listeners = new Set<() => void>()
window.addEventListener('hashchange', () => {
  current = parse(location.hash)
  listeners.forEach((l) => l())
})

export function useRoute(): Route {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
}

// How many in-app steps can be undone with history.back() without leaving the app.
let depth = 0
let pending = false
window.addEventListener('hashchange', () => {
  if (pending) pending = false
  else depth = Math.max(0, depth - 1) // the browser's own back/forward
})

export function navigate(route: Route, { replace = false } = {}) {
  const next = href(route)
  if (next === location.hash || (next === '#/' && location.hash === '')) return
  if (replace) {
    history.replaceState(null, '', next)
    current = parse(next)
    listeners.forEach((l) => l())
  } else {
    pending = true
    depth++
    location.hash = next.slice(1)
  }
}

/** Back within the app when there is in-app history, else up to `fallback`. */
export function back(fallback: Route = { name: 'nearby' }) {
  if (depth > 0) {
    depth--
    pending = true
    history.back()
  } else navigate(fallback, { replace: true })
}
