// The page's side of the browser engine: starts the worker and turns /api/* requests into
// messages to it.

import type { EngineMessage, EngineReply } from './worker'

let worker: Worker | null = null
let seq = 0
const pending = new Map<number, (reply: EngineReply) => void>()

function engine(): Worker {
  if (worker) return worker
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'adanabus-engine' })
  const send = (m: EngineMessage) => w.postMessage(m)
  w.addEventListener('message', (e: MessageEvent<EngineReply>) => {
    const done = pending.get(e.data.id)
    pending.delete(e.data.id)
    done?.(e.data)
  })
  w.addEventListener('error', () => {
    for (const [id, done] of pending) done({ id, status: 500, body: { error: 'Tarayıcı motoru çalışmadı' } })
    pending.clear()
  })
  // The published data sits next to the page (works under a GitHub Pages project path too).
  send({ type: 'init', dataUrl: new URL('data/', document.baseURI).href })
  document.addEventListener('visibilitychange', () => send({ type: 'visible', value: document.visibilityState === 'visible' }))
  worker = w
  return w
}

/** Answers an /api/* path inside the browser, as the server would. */
export function engineRequest(path: string, signal?: AbortSignal): Promise<{ status: number; body: unknown }> {
  const w = engine()
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'))
    const id = ++seq
    pending.set(id, resolve)
    signal?.addEventListener('abort', () => {
      pending.delete(id)
      reject(new DOMException('Aborted', 'AbortError'))
    })
    w.postMessage({ type: 'request', id, path } satisfies EngineMessage)
  })
}
