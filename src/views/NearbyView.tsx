import { Location04Icon, MapsLocation01Icon } from '@hugeicons/core-free-icons'
import { useEffect, useMemo, useRef } from 'react'

import { GlassButton } from '@/components/liquid-glass'
import { Empty, ErrorNote, Icon, SectionTitle, SkeletonRows } from '@/components/ui'
import { useApp, useScene } from '@/app/context'
import { api } from '@/lib/api'
import { formatDistance, prettyName, walkMinutes } from '@/lib/format'
import { startLocation, useGeo, usePolling } from '@/lib/hooks'
import { navigate } from '@/lib/router'
import { ADANA } from '@/map/transitMap'

import { ArrivalsPreview } from './Arrivals'

export function NearbyView() {
  const geo = useGeo()
  const { map } = useApp()
  const here = geo.position ?? ADANA
  // Re-ask only when the user has moved about 100 m.
  const key = `${here.lat.toFixed(3)},${here.lng.toFixed(3)}`
  const nearby = usePolling(`nearby:${key}`, (signal) => api.nearby(here.lat, here.lng, 900, signal), 120_000, true)
  const stops = useMemo(() => (nearby.data ?? []).slice(0, 12), [nearby.data])

  useScene(
    {
      line: null,
      stops: stops.map((s) => ({ id: s.id, name: prettyName(s.name), lat: s.lat, lng: s.lng })),
      catalog: true,
      selectedStop: null,
      vehicles: 'city',
      selectedVehicle: null,
    },
    [stops],
  )

  // Frame the user and the nearest stops once, when the location first arrives.
  const framed = useRef('')
  useEffect(() => {
    if (!geo.position || stops.length === 0 || framed.current === key) return
    framed.current = key
    map()?.fitPoints([geo.position, ...stops.slice(0, 5)], 16)
  }, [geo.position, stops, key, map])

  return (
    <div className="pb-6">
      {geo.status !== 'on' && (
        <div className="mx-4 mt-1 flex items-center gap-3 rounded-2xl bg-[var(--hairline)] p-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--accent)]/12 text-[var(--accent)]">
            <Icon icon={MapsLocation01Icon} size={20} />
          </div>
          <p className="min-w-0 flex-1 text-[13px] leading-snug text-[var(--muted)]">
            {geo.status === 'denied'
              ? 'Konum izni kapalı. Tarayıcı ayarlarından izin verirsen yakınındaki durakları gösteririz.'
              : geo.status === 'asking'
                ? 'Konumun alınıyor…'
                : 'Şimdilik şehir merkezi gösteriliyor. Konumunu paylaşırsan en yakın duraklar gelir.'}
          </p>
          {geo.status !== 'asking' && geo.status !== 'denied' && (
            <GlassButton size="sm" material="tinted" className="shrink-0 bg-[var(--accent)] text-white" onClick={() => startLocation()}>
              Konumum
            </GlassButton>
          )}
        </div>
      )}

      <SectionTitle trailing={stops.length ? `${stops.length} durak` : undefined}>{geo.position ? 'Yakınındaki duraklar' : 'Merkezdeki duraklar'}</SectionTitle>

      {nearby.error && !nearby.data && <ErrorNote message={nearby.error} onRetry={nearby.refresh} />}
      {!nearby.data && !nearby.error && <SkeletonRows count={4} />}
      {nearby.data && stops.length === 0 && (
        <Empty icon={Location04Icon} title="Yakında durak yok">
          900 metre içinde durak bulunamadı. Haritada başka bir yere bakmak için hat ya da durak arayabilirsin.
        </Empty>
      )}

      <ul className="flex flex-col gap-1 px-2">
        {stops.map((s, i) => (
          <li key={s.id} className="rounded-2xl">
            <button
              type="button"
              onClick={() => navigate({ name: 'stop', id: s.id })}
              className="flex w-full items-start gap-3 rounded-2xl px-3 pt-3 pb-2 text-left transition-colors hover:bg-[var(--hairline)] focus-visible:bg-[var(--hairline)] focus-visible:outline-none"
            >
              <div className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--hairline)] text-[var(--muted)]">
                <Icon icon={Location04Icon} size={18} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold">{prettyName(s.name)}</p>
                <p className="text-[12.5px] text-[var(--muted)] tabular">
                  {formatDistance(s.distance)} · {walkMinutes(s.distance)} dk yürüme
                  {s.routes.length > 0 && ` · ${s.routes.length} hat`}
                </p>
              </div>
            </button>
            {i < 4 ? (
              <div className="pl-12">
                <ArrivalsPreview
                  stopId={s.id}
                  onPick={(a) => navigate(a.dir ? { name: 'line', code: a.route, dir: a.dir, vehicle: a.vehicleId, stop: s.id } : { name: 'stop', id: s.id })}
                />
              </div>
            ) : (
              s.routes.length > 0 && (
                <p className="truncate pr-3 pb-3 pl-15 text-[12px] text-[var(--muted)]">Hatlar: {s.routes.join(', ')}</p>
              )
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
