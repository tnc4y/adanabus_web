// The web site's engine, in a Web Worker so the page stays smooth. See core.ts.

import { engineAnswer, setEngineVisible, startEngine } from './core.ts'

export type EngineMessage = { type: 'init'; dataUrl: string } | { type: 'request'; id: number; path: string } | { type: 'visible'; value: boolean }
export type EngineReply = { id: number; status: number; body: unknown }

const scope = self as unknown as {
  postMessage(message: EngineReply): void
  addEventListener(type: 'message', listener: (e: MessageEvent<EngineMessage>) => void): void
}

scope.addEventListener('message', (e) => {
  const m = e.data
  if (m.type === 'init') void startEngine(m.dataUrl)
  else if (m.type === 'visible') setEngineVisible(m.value)
  else if (m.type === 'request') void engineAnswer(m.path).then((r) => scope.postMessage({ id: m.id, ...r }))
})
