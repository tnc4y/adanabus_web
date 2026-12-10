import { Bus01Icon } from '@hugeicons/core-free-icons'
import { useEffect, useMemo, useRef } from 'react'

import { DetailHeader, Empty, ErrorNote, FavoriteButton, RouteBadge, SectionTitle, SkeletonRows } from '@/components/ui'
import { useApp, useScene } from '@/app/context'
import { api } from '@/lib/api'
import { routeColor } from '@/lib/colors'
import { distance } from '@/lib/geo'
import { favorites, useFavorites } from '@/lib/favorites'
import { ago, clock, formatDistance, prettyName, walkMinutes } from '@/lib/format'
import { useGeo, useNow, usePolling } from '@/lib/hooks'
import { back, navigate } from '@/lib/router'

import { ArrivalRow } from './Arrivals'

export function StopView({ id }: { id: string }) {
  const { map, catalog } = useApp()
  useFavorites()
  const geo = useGeo()
  const now = useNow(5000)
  const { data, error, refresh, updatedAt } = usePolling(`stop:${id}`, (signal) => api.stop(id, signal), 15_000)
  const stopInfo = data?.stop.id === id ? data : null
  const fromCatalog = catalog.data?.find((s) => s.id === id)
  const stop = useMemo(
    () => stopInfo?.stop ?? (fromCatalog ? { id, name: fromCatalog.name, lat: fromCatalog.lat, lng: fromCatalog.lng } : null),
    [stopInfo, fromCatalog, id],
  )
  const arrivals = useMemo(() => stopInfo?.arrivals ?? [], [stopInfo])

  useScene(
    {
      line: null,
      stops: stop ? [{ id: stop.id, name: prettyName(stop.name), lat: stop.lat, lng: stop.lng }] : [],
      catalog: true,
      selectedStop: stop?.id ?? null,
      vehicles: arrivals.map((a) => ({
        id: a.vehicleId,
        route: a.route,
        lat: a.lat,
        lng: a.lng,
        heading: a.heading,
        state: 'moving' as const,
        phase: a.phase ?? undefined,
        speedKmh: a.speedKmh,
        color: routeColor(a.route),
      })),
      selectedVehicle: null,
    },
    [stop?.id, stop?.lat, stop?.lng, stopInfo],
  )

  // Frame the stop and the buses on their way to it, once per stop.
  const framed = useRef('')
  useEffect(() => {
    if (!stop || framed.current === id) return
    // Wait for the arrivals (unless they failed), so the buses on their way are in the frame too.
    if (!stopInfo && !(error && fromCatalog)) return
    framed.current = id
    const near = arrivals.filter((a) => (a.minutes ?? 99) <= 12).slice(0, 4)
    map()?.fitPoints([stop, ...near], 16)
  }, [stop, stopInfo, fromCatalog, arrivals, id, map, error])

  const routes = useMemo(() => {
    const list = new Map<string, { code: string; name: string; dir: '0' | '1' | '' }>()
    for (const r of stopInfo?.routes ?? []) if (!list.has(r.code)) list.set(r.code, r)
    for (const code of fromCatalog?.routes ?? []) if (!list.has(code)) list.set(code, { code, name: '', dir: '' })
    return [...list.values()].sort((a, b) => a.code.localeCompare(b.code, 'tr', { numeric: true }))
  }, [stopInfo, fromCatalog])

  const away = geo.position && stop ? distance(geo.position, stop) : null
  const fav = favorites.hasStop(id)

  return (
    <div className="pb-8">
      <DetailHeader
        onBack={() => back({ name: 'nearby' })}
        actions={stop && <FavoriteButton active={fav} label="Durağı" onToggle={() => favorites.toggleStop({ id, name: stop.name, lat: stop.lat, lng: stop.lng })} />}
      >
        <p className="truncate text-[17px] leading-tight font-bold">{stop ? prettyName(stop.name) : 'Durak'}</p>
        <p className="truncate text-[12.5px] text-[var(--muted)] tabular">
          Durak {id}
          {away !== null && ` · ${formatDistance(away)} · ${walkMinutes(away)} dk yürüme`}
        </p>
      </DetailHeader>

      <SectionTitle trailing={updatedAt ? `Güncellendi ${ago(updatedAt, now)}` : undefined}>Yaklaşan otobüsler</SectionTitle>
      {error && !stopInfo && <ErrorNote message={error} onRetry={refresh} />}
      {!stopInfo && !error && <SkeletonRows count={3} />}
      {stopInfo && arrivals.length === 0 && (
        <Empty icon={Bus01Icon} title="Şu an yaklaşan otobüs yok">
          Bu durağa yaklaşan araç görünmüyor. Aşağıdaki hatlardan sefer saatlerine bakabilirsin.
        </Empty>
      )}
      <ul className="flex flex-col px-2">
        {arrivals.map((a) => (
          <li key={`${a.vehicleId}-${a.route}`}>
            <ArrivalRow
              a={a}
              onClick={() => (a.dir ? navigate({ name: 'line', code: a.route, dir: a.dir, vehicle: a.vehicleId, stop: id }) : map()?.flyTo(a, 16))}
            />
          </li>
        ))}
      </ul>
      {stopInfo && arrivals.length > 0 && (
        <p className="px-4 pt-1 text-[11.5px] leading-relaxed text-[var(--muted)]">Dakikalar Kentkart'ın canlı tahminidir; otobüse dokununca hattı ve aracın hızını görürsün.</p>
      )}

      {stopInfo && stopInfo.planned.length > 0 && (
        <section aria-label="Henüz yola çıkmamış otobüsler">
          <SectionTitle trailing="Tahmini">Henüz yola çıkmamış</SectionTitle>
          <ul className="flex flex-col px-2">
            {stopInfo.planned.map((p, i) => (
              <li key={`${p.route}-${p.dir}-${p.departAt}-${i}`}>
                <button
                  type="button"
                  onClick={() => navigate({ name: 'line', code: p.route, dir: p.dir, stop: id })}
                  className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-[var(--hairline)]"
                >
                  <RouteBadge code={p.route} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14.5px] font-semibold">{prettyName(p.headSign) || `${p.route} numaralı hat`}</p>
                    <p className="truncate text-[12px] text-[var(--muted)] tabular">
                      {p.source === 'terminal'
                        ? `${p.plate ?? 'Otobüs'} ilk durakta · kalkış ${clock(p.departAt)}`
                        : p.source === 'incoming'
                          ? `${p.plate ?? 'Otobüs'} diğer yönü bitiriyor · kalkış ~${clock(p.departAt)}`
                          : `Tarife ${p.scheduled ?? clock(p.departAt)} kalkışı · araç görünmüyor`}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end leading-tight">
                    <span className="text-[16px] font-bold text-[var(--muted)] tabular">~{p.minutes} dk</span>
                    <span className="text-[11px] text-[var(--muted)]">{p.source === 'schedule' ? 'tarife' : 'tahmin'}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
          <p className="px-4 pt-1 text-[11.5px] leading-relaxed text-[var(--muted)]">
            İlk durakta bekleyen ya da diğer yönü bitiren otobüsün kalkışı ve öğrenilen yol süresiyle hesaplanır.
          </p>
        </section>
      )}

      {routes.length > 0 && (
        <>
          <SectionTitle>Bu duraktan geçen hatlar</SectionTitle>
          <div className="flex flex-wrap gap-2 px-4">
            {routes.map((r) => (
              <button
                key={r.code}
                type="button"
                onClick={() => navigate({ name: 'line', code: r.code, dir: r.dir || '0', stop: id })}
                className="inline-flex max-w-full items-center gap-2 rounded-xl bg-[var(--hairline)] py-1 pr-3 pl-1 text-[13px] font-medium transition-colors hover:bg-[color-mix(in_srgb,var(--hairline)_60%,var(--accent)_14%)]"
              >
                <RouteBadge code={r.code} size="sm" />
                {r.name && <span className="truncate">{prettyName(r.name)}</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
