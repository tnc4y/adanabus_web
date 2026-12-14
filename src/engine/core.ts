// The engine without a server: the same code the Node server runs (server/: collector,
// fleet, ETA, traffic, planner), set up for a browser. Two hosts use it:
//   - the web site, in a Web Worker (worker.ts);
//   - the mobile app, in a hidden WebView (embed.ts).
// Live buses and stop arrivals come straight from Kentkart; the line list, shapes, stops and
// timetables start from the site's published data/ files; what it learns (stop-to-stop
// times, layovers, street speeds) is kept in IndexedDB on the device.
// It only polls lines someone is looking at (and every line while the city map is open).

import { setPaused, startBackground } from '../../server/collector.ts'
import { setPlatform } from '../../server/platform.ts'
import { answer } from '../../server/routes.ts'
import { memoryBackend, setStoreBackend, store, type MemorySnapshot } from '../../server/store.ts'
import type { RouteInfo } from '../lib/types.ts'
import { idbGet, idbSet } from './idb.ts'

export type EngineAnswer = { status: number; body: unknown }

const learned = memoryBackend(true)
let ready: Promise<void> | null = null

/** Age of a saved document: the network has savedAt, the stop catalogue updatedAt. */
const stamp = (v: unknown) => {
  const o = v as { savedAt?: number; updatedAt?: number } | null
  return o?.savedAt ?? o?.updatedAt ?? 0
}

/** Starts the engine once; dataUrl is the folder with routes.json, network.json, stops.json. */
export function startEngine(dataUrl: string): Promise<void> {
  ready ??= (async () => {
    const published = async <T,>(name: string): Promise<T | null> => {
      const res = await fetch(new URL(`${name}.json`, dataUrl))
      return res.ok ? ((await res.json()) as T) : null
    }
    // Empty: the client token in server/defaults.ts.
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
    setInterval(saveLearned, 60_000)
  })()
  return ready
}

/** Writes what was learnt so far to IndexedDB (also when the app goes to the background). */
export function saveLearned() {
  store.flush()
  void idbSet('learned', learned.snapshot()).catch(() => {})
}

/** Pauses polling while nobody is looking (hidden tab, app in the background). */
export function setEngineVisible(visible: boolean) {
  setPaused(!visible)
  if (!visible) saveLearned()
}

/** Answers an /api/* path ("/api/line?route=140&dir=1") as the server would. */
export async function engineAnswer(path: string): Promise<EngineAnswer> {
  try {
    if (!ready) throw new Error('Motor başlatılmadı')
    await ready
    const url = new URL(path, 'https://engine.local')
    const r = await answer(url.pathname, url.searchParams)
    return { status: r.status, body: r.body }
  } catch (error) {
    return { status: 500, body: { error: error instanceof Error ? error.message : 'Motor hatası' } }
  }
}
