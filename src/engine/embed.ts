// The mobile app's engine: the same engine as the web site (core.ts), run in a hidden
// WebView. The Flutter side (mobile/lib/engine/) loads this file into a page whose base URL
// is the published site, so data/ resolves there and Kentkart sees an https origin, then
// talks to it through window.adanabus. Answers are JSON text, which crosses the bridge as is.

import { engineAnswer, setEngineVisible, startEngine } from './core.ts'

declare global {
  interface Window {
    adanabus: {
      start(dataUrl: string): Promise<boolean>
      request(path: string): Promise<string>
      visible(value: boolean): void
    }
  }
}

window.adanabus = {
  start: (dataUrl) => startEngine(dataUrl).then(() => true),
  request: async (path) => JSON.stringify(await engineAnswer(path)),
  visible: (value) => setEngineVisible(value),
}
