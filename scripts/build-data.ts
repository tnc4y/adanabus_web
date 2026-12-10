// Writes the static data the browser engine starts from (public/data/), for a site
// without a server (GitHub Pages):
//   routes.json   the line list (Adana API; needs ADANA_EMAIL/ADANA_PASSWORD, else the
//                 published copy is kept)
//   network.json  every line's shape, stops and timetable (Kentkart; needs KENTKART_TOKEN)
//   stops.json    the stop catalogue built from them
//
// Run: npm run data   (reads .env; lines fetched in the last 6 hours come from .cache/)

import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { loadRoutes, loadSavedNetwork, networkSnapshot, refreshNetwork, stopCatalog } from '../server/network.ts'
import { setupNode } from '../server/node.ts'

setupNode({ store: false })
const OUT = path.resolve(process.cwd(), 'public', 'data')
mkdirSync(OUT, { recursive: true })

const write = (name: string, value: unknown) => {
  const file = path.join(OUT, `${name}.json`)
  writeFileSync(file, JSON.stringify(value))
  console.log(`${path.relative(process.cwd(), file)}: ${(JSON.stringify(value).length / 1024).toFixed(0)} KB`)
}

const routes = await loadRoutes()
if (!routes.length) throw new Error('Hat listesi boş.')
write('routes', routes)

await loadSavedNetwork()
if (process.env.KENTKART_TOKEN?.trim()) {
  let done = 0
  await refreshNetwork(() => {
    if (++done % 25 === 0) console.log(`  ${done} hat yönü alındı`)
  })
} else {
  console.warn('KENTKART_TOKEN yok: kayıtlı ağ verisi kullanılıyor.')
}

const network = networkSnapshot()
const keys = new Set(routes.flatMap((r) => r.directions.map((d) => `${r.code}|${d.dir}`)))
const missing = [...keys].filter((k) => !network.lines.some((l) => `${l.route}|${l.dir}` === k))
if (network.lines.length < keys.size * 0.8) throw new Error(`Ağ verisi eksik: ${network.lines.length}/${keys.size} hat yönü.`)
if (missing.length) console.warn(`Eksik hat yönleri (${missing.length}): ${missing.slice(0, 12).join(', ')}`)
write('network', network)

const catalog = stopCatalog()
if (!catalog?.stops.length) throw new Error('Durak kataloğu oluşturulamadı.')
write('stops', catalog)
