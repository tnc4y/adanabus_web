// The engine in the browser, for a site without a server (GitHub Pages). It is the same
// code the Node server runs (server/: collector, fleet, ETA, traffic, planner), here in a
// Web Worker so the page stays smooth:
//   - live buses and stop arrivals come straight from Kentkart (it answers any origin);
//   - the line list, shapes, stops and timetables start from the published data/ files;
//   - what it learns (stop-to-stop times, layovers, street speeds) is kept in IndexedDB,
//     so it gets better on this device the more it is used.
// It only polls lines someone is looking at (and every line while the city map is open),
// and nothing while the tab is hidden.

import { setPaused, startBackground } from '../../server/collector.ts'
import { setPlatform } from '../../server/platform.ts'
import { answer } from '../../server/routes.ts'
import { memoryBackend, setStoreBackend, store, type MemorySnapshot } from '../../server/store.ts'
import type { RouteInfo } from '../lib/types.ts'
import { idbGet, idbSet } from './idb.ts'

export type EngineMessage = { type: 'init'; dataUrl: string } | { type: 'request'; id: number; path: string } | { type: 'visible'; value: boolean }
export type EngineReply = { id: number; status: number; body: unknown }

const scope = self as unknown as {
  postMessage(message: EngineReply): void
  addEventListener(type: 'message', listener: (e: MessageEvent<EngineMessage>) => void): void
}

const learned = memoryBackend(true)
let ready: Promise<void> | null = null

/** Age of a saved document: the network has savedAt, the stop catalogue updatedAt. */
const stamp = (v: unknown) => {
  const o = v as { savedAt?: number; updatedAt?: number } | null
  return o?.savedAt ?? o?.updatedAt ?? 0
}

function init(dataUrl: string): Promise<void> {
  ready ??= (async () => {
    const published = async <T,>(name: string): Promise<T | null> => {
      const res = await fetch(new URL(`${name}.json`, dataUrl))
      return res.ok ? ((await res.json()) as T) : null
    }
    const token = (import.meta.env.VITE_KENTKART_TOKEN ?? '').trim()
    setPlatform({
      env: (key) => (key === 'KENTKART_TOKEN' ? token : ''),
      // Whichever is newer: the copy this device saved, or the one published with the site.
      async load<T>(name: 'network' | 'stops') {
        const [mine, site] = await Promise.all([idbGet<T>(name).catch(() => null), published<T>(name).catch(() => null)])
        return stamp(mine) >= stamp(site) && mine ? mine : site
      },
      save(name, value) {
        void idbSet(name, value).catch(() => {})
      },
      routes: async () => (await published<RouteInfo[]>('routes')) ?? [],
      background: { mode: 'demand', activeEvery: 45_000, refreshNetwork: false, shapeMaxAge: 3 * 86_400_000 },
    })
    const saved = await idbGet<MemorySnapshot>('learned').catch(() => null)
    if (saved) learned.restore(saved)
    setStoreBackend(learned)
    startBackground()
    setInterval(() => {
      store.flush()
      void idbSet('learned', learned.snapshot()).catch(() => {})
    }, 60_000)
  })()
  return ready
}

scope.addEventListener('message', (e) => {
  const m = e.data
  if (m.type === 'init') void init(m.dataUrl)
  else if (m.type === 'visible') setPaused(!m.value)
  else if (m.type === 'request') {
    void (async () => {
      try {
        if (!ready) throw new Error('Motor başlatılmadı')
        await ready
        const url = new URL(m.path, 'https://engine.local')
        const r = await answer(url.pathname, url.searchParams)
        scope.postMessage({ id: m.id, status: r.status, body: r.body })
      } catch (error) {
        scope.postMessage({ id: m.id, status: 500, body: { error: error instanceof Error ? error.message : 'Motor hatası' } })
      }
    })()
  }
})
