// What the engine (network, collector, fleet, planner …) needs from the place it runs in.
// It runs either in Node (server/index.ts, the Vite dev server, scripts/build-data.ts) or
// in the browser, inside a Web Worker (src/engine/worker.ts) when the site is static
// (GitHub Pages). Nothing else in the engine touches Node or browser-only APIs.

import type { RouteInfo } from '../src/lib/types.ts'

export type Platform = {
  /** Settings such as KENTKART_TOKEN; empty when unset. */
  env(key: string): string
  /** A saved document (network, stops), or null. */
  load<T>(name: 'network' | 'stops'): Promise<T | null>
  /** Keeps a document for the next start; may do nothing. */
  save(name: 'network' | 'stops', value: unknown): void
  /** The line list. Without it the Adana API is asked (needs ADANA_EMAIL/ADANA_PASSWORD). */
  routes?: () => Promise<RouteInfo[]>
  /** Sent to third-party services that ask for one (a browser sends its own). */
  userAgent?: string
  /** How the collector behaves. */
  background: {
    /** full: every line all the time. demand: lines someone looks at (and the city map while open). */
    mode: 'full' | 'demand'
    /** Poll interval of lines with buses out, ms. */
    activeEvery: number
    /** Fetch every missing or old line shape at start-up and hourly. */
    refreshNetwork: boolean
    /** A line's shape and timetable are fetched again after this long, ms. */
    shapeMaxAge: number
  }
}

let current: Platform = {
  env: () => '',
  load: async () => null,
  save: () => {},
  background: { mode: 'demand', activeEvery: 30_000, refreshNetwork: false, shapeMaxAge: 6 * 3600_000 },
}

export const platform = () => current

export function setPlatform(p: Platform) {
  current = p
}
