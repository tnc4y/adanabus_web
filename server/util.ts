// Small helpers shared by the server modules.

export const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v ?? '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

export const flag = (v: unknown) => String(v ?? '') === '1'

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function median(values: number[]): number | null {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export type Cached<T> = { value?: T; at: number; inflight?: Promise<T> }

/** Shares one upstream request between callers and keeps its answer for `ttl` ms. */
export function cached<T>(store: Map<string, Cached<T>>, key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now()
  const entry = store.get(key) ?? { at: 0 }
  if (entry.value !== undefined && now - entry.at < ttl) return Promise.resolve(entry.value)
  if (entry.inflight) return entry.inflight
  entry.inflight = load()
    .then((value) => {
      entry.value = value
      entry.at = Date.now()
      return value
    })
    .finally(() => {
      entry.inflight = undefined
    })
  store.set(key, entry)
  // A stale answer is better than none while the new one loads (and if it fails).
  if (entry.value !== undefined) return entry.inflight.catch(() => entry.value as T)
  return entry.inflight
}

/** Standard normal CDF (Abramowitz–Stegun), for "will I make the transfer" odds. */
export function normalCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x))
  const d = 0.3989423 * Math.exp((-x * x) / 2)
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))))
  return x > 0 ? 1 - p : p
}
