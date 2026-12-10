/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** API server for a static build (GitHub Pages); empty means the page's own server. */
  readonly VITE_API_BASE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
