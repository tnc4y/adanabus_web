// The engine's platform when it runs in Node: settings from the environment (.env),
// saved documents in .cache/, learnt data in SQLite.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import type { RouteInfo } from '../src/lib/types.ts'
import { setPlatform, type Platform } from './platform.ts'
import { sqliteBackend } from './sqlite.ts'
import { setStoreBackend } from './store.ts'

const CACHE_DIR = path.resolve(process.cwd(), '.cache')
/** The line list published with the static site, used when there are no Adana credentials. */
const PUBLISHED_ROUTES = path.resolve(process.cwd(), 'public', 'data', 'routes.json')

const env = (key: string) => process.env[key]?.trim() ?? ''

function readJson<T>(file: string): T | null {
  try {
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : null
  } catch {
    return null
  }
}

export function nodePlatform(): Platform {
  const hasAdana = !!env('ADANA_EMAIL') && !!env('ADANA_PASSWORD')
  return {
    env,
    load: async (name) => readJson(path.join(CACHE_DIR, `${name}.json`)),
    save(name, value) {
      try {
        mkdirSync(CACHE_DIR, { recursive: true })
        writeFileSync(path.join(CACHE_DIR, `${name}.json`), JSON.stringify(value))
      } catch {
        // read-only disk: it lives in memory
      }
    },
    routes:
      !hasAdana && existsSync(PUBLISHED_ROUTES)
        ? async () => readJson<RouteInfo[]>(PUBLISHED_ROUTES) ?? []
        : undefined,
    userAgent: 'adanabus-web (self-hosted transit app)',
    background: {
      mode: env('COLLECTOR') === 'off' ? 'demand' : 'full',
      activeEvery: (Number(env('COLLECT_INTERVAL')) || 30) * 1000,
      refreshNetwork: true,
      shapeMaxAge: 6 * 3600_000,
    },
  }
}

/** Loads .env and sets up the Node platform and the SQLite store (once per process). */
export function setupNode(options: { store?: boolean } = {}) {
  if (existsSync('.env')) process.loadEnvFile('.env')
  setPlatform(nodePlatform())
  if (options.store !== false) setStoreBackend(sqliteBackend())
}
