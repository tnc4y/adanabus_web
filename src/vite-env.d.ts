/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "browser": no server; the engine runs in a Web Worker (GitHub Pages build). */
  readonly VITE_ENGINE?: string
  /** Kentkart client token for the browser engine (the same one the mobile app ships). */
  readonly VITE_KENTKART_TOKEN?: string
  /** API server for a page served elsewhere; empty means the page's own server. */
  readonly VITE_API_BASE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
