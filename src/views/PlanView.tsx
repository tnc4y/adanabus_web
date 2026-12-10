import {
  ArrowUpDownIcon,
  Cancel01Icon,
  Clock01Icon,
  Gps01Icon,
  Location04Icon,
  MapPinIcon,
  Route03Icon,
  Search01Icon,
  WalkingIcon,
} from '@hugeicons/core-free-icons'
import { useEffect, useMemo, useRef, useState } from 'react'

import { GlassButton } from '@/components/liquid-glass'
import { Empty, ErrorNote, Icon, Notice, RouteBadge, SectionTitle, SkeletonRows } from '@/components/ui'
import { useApp, useScene, type PickedPoint } from '@/app/context'
import { api } from '@/lib/api'
import { routeColor } from '@/lib/colors'
import { distance } from '@/lib/geo'
import { clock, formatDistance, minutesUntil, prettyName, span } from '@/lib/format'
import { startLocation, useGeo, useNow, usePolling } from '@/lib/hooks'
import { navigate } from '@/lib/router'
import type { BusLeg, Catch, Itinerary, Place, PlanPoint, Stop } from '@/lib/types'
import type { MapPlan, MapStop } from '@/map/transitMap'

type Value = PlanPoint | 'me' | null

const encode = (p: PlanPoint | 'me') => (p === 'me' ? 'me' : `${p.lat.toFixed(5)},${p.lng.toFixed(5)}|${p.name}`)

function decode(v: string | undefined): Value {
  if (!v) return null
  if (v === 'me') return 'me'
  const bar = v.indexOf('|')
  const [lat, lng] = (bar >= 0 ? v.slice(0, bar) : v).split(',').map(Number)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return { lat, lng, name: bar >= 0 ? v.slice(bar + 1) : 'Seçilen nokta' }
}

const VERDICT: Record<Catch['verdict'], { label: string; tone: string }> = {
  easy: { label: 'Rahat', tone: 'bg-emerald-500/14 text-emerald-700 dark:text-emerald-300' },
  likely: { label: 'Büyük ihtimalle', tone: 'bg-lime-500/16 text-lime-800 dark:text-lime-300' },
  risky: { label: 'Riskli', tone: 'bg-amber-500/18 text-amber-800 dark:text-amber-300' },
  unlikely: { label: 'Zor', tone: 'bg-red-500/14 text-red-700 dark:text-red-300' },
}

const SOURCE: Record<BusLeg['source'], string> = {
  live: 'Canlı',
  terminal: 'İlk durakta bekliyor',
  incoming: 'Diğer yönden geliyor',
  schedule: 'Tarifeye göre',
}

export function PlanView({ from: fromParam, to: toParam }: { from?: string; to?: string }) {
  const { catalog, pick, map, expand, city } = useApp()
  const geo = useGeo()
  const now = useNow(15_000)
  // Stable objects per URL value: they feed the map scene, which must not change every render.
  const fromValue: Value = useMemo(() => decode(fromParam) ?? 'me', [fromParam])
  const toValue: Value = useMemo(() => decode(toParam), [toParam])
  const [picking, setPicking] = useState<'from' | 'to' | null>(null)
  const [selected, setSelected] = useState(0)

  const set = (which: 'from' | 'to', v: Value) => {
    const next = { from: which === 'from' ? v : fromValue, to: which === 'to' ? v : toValue }
    setSelected(0)
    navigate({ name: 'plan', from: next.from ? encode(next.from) : undefined, to: next.to ? encode(next.to) : undefined }, { replace: true })
  }

  // "me" becomes a point once the location is known.
  const me = geo.position
  const meLat = me?.lat
  const meLng = me?.lng
  const mePoint = useMemo<PlanPoint | null>(() => (meLat !== undefined && meLng !== undefined ? { lat: meLat, lng: meLng, name: 'Konumum' } : null), [meLat, meLng])
  const from = fromValue === 'me' ? mePoint : fromValue
  const to = toValue === 'me' ? mePoint : toValue
  useEffect(() => {
    if ((fromValue === 'me' || toValue === 'me') && geo.status === 'idle') startLocation()
  }, [fromValue, toValue, geo.status])

  // Re-plan when the points change (the phone's position only every ~100 m).
  const round = (p: PlanPoint | null) => (p ? `${p.lat.toFixed(3)},${p.lng.toFixed(3)}` : '')
  const planKey = from && to ? `plan:${fromValue === 'me' ? round(from) : encode(from)}>${toValue === 'me' ? round(to) : encode(to)}` : null
  const result = usePolling(planKey, (signal) => api.plan(from!, to!, signal), 30_000)
  const options = result.data?.options ?? []
  const option = options[Math.min(selected, options.length - 1)] ?? null

  // Map picking.
  useEffect(() => {
    if (!picking) return
    pick((p: PickedPoint) => {
      const name = p.name ? prettyName(p.name) : nearbyName(p, catalog.data)
      set(picking, { lat: p.lat, lng: p.lng, name })
      setPicking(null)
    })
    return () => pick(null)
  }, [picking]) // eslint-disable-line react-hooks/exhaustive-deps

  const mapPlan = useMemo<MapPlan | null>(() => {
    if (!option || !from || !to) return null
    return {
      key: `${result.updatedAt}-${selected}`,
      from,
      to,
      legs: option.legs.map((l) =>
        l.kind === 'bus'
          ? { kind: 'bus' as const, color: routeColor(l.route), coords: l.shape }
          : {
              kind: 'walk' as const,
              color: '#666',
              coords: [
                [l.from.lng, l.from.lat],
                [l.to.lng, l.to.lat],
              ] as [number, number][],
            },
      ),
    }
  }, [option, from, to, selected, result.updatedAt])

  const planStops = useMemo<MapStop[]>(() => {
    if (!option) return []
    return option.legs.flatMap((l) =>
      l.kind === 'bus'
        ? [
            { id: l.from.id, name: prettyName(l.from.name), lat: l.from.lat, lng: l.from.lng, color: routeColor(l.route) },
            { id: l.to.id, name: prettyName(l.to.name), lat: l.to.lat, lng: l.to.lng, color: routeColor(l.route) },
          ]
        : [],
    )
  }, [option])

  const liveIds = useMemo(() => new Set(option?.legs.flatMap((l) => (l.kind === 'bus' && l.vehicleId ? [l.vehicleId] : [])) ?? []), [option])
  const liveBuses = useMemo(
    () =>
      (city.data?.vehicles ?? [])
        .filter((v) => liveIds.has(v.id))
        .map((v) => ({ id: v.id, route: v.route, lat: v.lat, lng: v.lng, heading: v.heading, state: v.state, phase: v.phase, speedKmh: v.speedKmh, color: routeColor(v.route) })),
    [city.data, liveIds],
  )

  useScene(
    {
      line: null,
      stops: planStops,
      catalog: true,
      selectedStop: null,
      vehicles: option ? liveBuses : 'city',
      selectedVehicle: null,
      plan: mapPlan,
    },
    [planStops, mapPlan, liveBuses, option],
  )

  // Frame the journey when another one is shown (not on every refresh).
  const frameKey = option && from && to ? `${selected}|${round(from)}|${round(to)}` : ''
  const framed = useRef('')
  useEffect(() => {
    if (!mapPlan || !frameKey || framed.current === frameKey) return
    framed.current = frameKey
    map()?.fitCoords(
      mapPlan.legs.flatMap((l) => l.coords),
      16,
    )
    expand('half')
  }, [mapPlan, frameKey, map, expand])

  return (
    <div className="pb-8">
      <div className="mx-4 mt-1 flex items-stretch gap-2 rounded-[22px] border border-[var(--hairline)] bg-[var(--surface-strong)] p-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <PlaceField label="Nereden" value={fromValue} geoStatus={geo.status} catalog={catalog.data} onChange={(v) => set('from', v)} onPick={() => setPicking('from')} picking={picking === 'from'} />
          <div className="mx-3 h-px bg-[var(--hairline)]" />
          <PlaceField label="Nereye" value={toValue} geoStatus={geo.status} catalog={catalog.data} onChange={(v) => set('to', v)} onPick={() => setPicking('to')} picking={picking === 'to'} autoFocus={!toValue} />
        </div>
        <GlassButton
          aria-label="Başlangıç ile varışı değiştir"
          className="w-10 shrink-0 self-center !px-0"
          onClick={() => {
            setSelected(0)
            navigate({ name: 'plan', from: toValue ? encode(toValue) : undefined, to: fromValue ? encode(fromValue) : undefined }, { replace: true })
          }}
          icon={<Icon icon={ArrowUpDownIcon} />}
        />
      </div>

      {picking && (
        <div className="px-4 pt-3">
          <Notice
            icon={MapPinIcon}
            title={`Haritada ${picking === 'from' ? 'başlangıç' : 'varış'} noktasına dokun`}
            action={
              <GlassButton size="sm" onClick={() => setPicking(null)} icon={<Icon icon={Cancel01Icon} size={16} />} aria-label="Seçimi bırak" className="w-9 !px-0" />
            }
          >
            Bir durağa dokunursan o durak seçilir.
          </Notice>
        </div>
      )}

      {(fromValue === 'me' || toValue === 'me') && !me && (
        <div className="px-4 pt-3">
          <Notice icon={Gps01Icon} title={geo.status === 'denied' ? 'Konum izni kapalı' : 'Konumun bekleniyor'}>
            {geo.status === 'denied' ? 'Başlangıç için haritadan bir nokta ya da durak seç.' : 'Konumun gelince yol tarifi hesaplanır.'}
          </Notice>
        </div>
      )}

      {!toValue && !picking && (
        <Empty icon={Route03Icon} title="Nereye gitmek istiyorsun?">
          Bir yer, adres ya da durak ara ya da haritadan seç. Aktarmalı yolları canlı otobüslere göre hesaplar, aktarmaya yetişip yetişemeyeceğini söyler.
        </Empty>
      )}

      {planKey && (
        <>
          <SectionTitle trailing={result.updatedAt ? `${clock(result.updatedAt)} itibarıyla` : undefined}>Seçenekler</SectionTitle>
          {result.error && !result.data && <ErrorNote message={result.error} onRetry={result.refresh} />}
          {!result.data && !result.error && <SkeletonRows count={3} />}
          {result.data && options.length === 0 && (
            <Empty icon={Route03Icon} title="Yol bulunamadı">
              {result.data.note ?? 'Bu iki nokta arasında şu an otobüsle bir yol yok.'}
            </Empty>
          )}
          {result.data?.note && options.length > 0 && <p className="px-4 pb-2 text-[12.5px] text-[var(--muted)]">{result.data.note}</p>}
          <ul className="flex flex-col gap-2 px-4">
            {options.map((it, i) => (
              <li key={i}>
                <OptionCard it={it} now={now} active={i === Math.min(selected, options.length - 1)} onClick={() => setSelected(i)} />
              </li>
            ))}
          </ul>
          {option && <Steps it={option} now={now} />}
          {result.data && options.length > 0 && (
            <p className="px-4 pt-3 text-[11.5px] leading-relaxed text-[var(--muted)]">
              Yürüme kuş uçuşu mesafenin 1,3 katı, 4,3 km/sa ile hesaplanır. Otobüs saatleri canlı konumlardan, ilk duraktaki otobüslerden ve tarifeden tahmin edilir; yetişme ihtimali iki tahminin belirsizliğinden çıkar. 30 saniyede bir yenilenir.
            </p>
          )}
        </>
      )}
    </div>
  )
}

/** "Seyhan Köprüsü yakını" for a tapped point, from the nearest stop. */
function nearbyName(p: { lat: number; lng: number }, stops: Stop[] | null): string {
  let best: { s: Stop; d: number } | null = null
  for (const s of stops ?? []) {
    const d = distance(p, s)
    if (!best || d < best.d) best = { s, d }
  }
  return best && best.d < 400 ? `${prettyName(best.s.name)} yakını` : 'Haritada seçilen nokta'
}

// ── A from/to field with suggestions ─────────────────────────────────────────

function PlaceField({
  label,
  value,
  geoStatus,
  catalog,
  onChange,
  onPick,
  picking,
  autoFocus = false,
}: {
  label: string
  value: Value
  geoStatus: string
  catalog: Stop[] | null
  onChange: (v: Value) => void
  onPick: () => void
  picking: boolean
  autoFocus?: boolean
}) {
  const [editing, setEditing] = useState(autoFocus)
  const [text, setText] = useState('')
  const [places, setPlaces] = useState<Place[]>([])
  const [searching, setSearching] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editing) input.current?.focus()
  }, [editing])

  // Places from the address search, a moment after typing stops.
  useEffect(() => {
    const q = text.trim()
    if (q.length < 3) {
      setPlaces([])
      return
    }
    const controller = new AbortController()
    const t = setTimeout(() => {
      setSearching(true)
      api
        .geocode(q, controller.signal)
        .then(setPlaces)
        .catch(() => {})
        .finally(() => setSearching(false))
    }, 350)
    return () => {
      clearTimeout(t)
      controller.abort()
    }
  }, [text])

  const stops = useMemo(() => {
    const q = text.trim().toLocaleLowerCase('tr-TR')
    if (q.length < 2 || !catalog) return []
    return catalog.filter((s) => s.name.toLocaleLowerCase('tr-TR').includes(q) || s.id === q).slice(0, 4)
  }, [text, catalog])

  const choose = (v: Value) => {
    onChange(v)
    setEditing(false)
    setText('')
  }

  const shown = value === 'me' ? 'Konumum' : (value?.name ?? '')

  return (
    <div className="relative">
      <label className="flex items-center gap-2 rounded-2xl px-3 py-2">
        <span className="w-16 shrink-0 text-[12px] font-semibold text-[var(--muted)]">{label}</span>
        {editing ? (
          <input
            ref={input}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditing(false)
            }}
            onBlur={() => setTimeout(() => setEditing(false), 180)}
            placeholder="Yer, adres ya da durak"
            className="min-w-0 flex-1 bg-transparent text-[14.5px] font-medium outline-none placeholder:text-[var(--muted)]"
            aria-label={label}
          />
        ) : (
          <button type="button" className={`min-w-0 flex-1 truncate text-left text-[14.5px] font-medium ${shown ? '' : 'text-[var(--muted)]'}`} onClick={() => setEditing(true)}>
            {picking ? 'Haritadan seçiliyor…' : shown || 'Seç'}
          </button>
        )}
      </label>
      {editing && (
        <ul className="absolute inset-x-0 top-full z-30 mt-1 flex max-h-80 flex-col overflow-y-auto rounded-2xl border border-[var(--hairline)] bg-[var(--surface-strong)] p-1 shadow-xl" role="listbox" aria-label={`${label} önerileri`}>
          {value !== 'me' && geoStatus !== 'denied' && (
            <Suggestion icon={Gps01Icon} title="Konumum" onPick={() => choose('me')} />
          )}
          <Suggestion
            icon={MapPinIcon}
            title="Haritadan seç"
            onPick={() => {
              setEditing(false)
              onPick()
            }}
          />
          {stops.map((s) => (
            <Suggestion key={s.id} icon={Location04Icon} title={prettyName(s.name)} detail={`Durak ${s.id}${s.routes.length ? ` · ${s.routes.slice(0, 5).join(', ')}` : ''}`} onPick={() => choose({ lat: s.lat, lng: s.lng, name: prettyName(s.name) })} />
          ))}
          {places.map((p, i) => (
            <Suggestion key={`${p.name}-${i}`} icon={Search01Icon} title={p.name} detail={p.detail} onPick={() => choose({ lat: p.lat, lng: p.lng, name: p.name })} />
          ))}
          {searching && <li className="px-3 py-2 text-[12.5px] text-[var(--muted)]">Adres aranıyor…</li>}
          {text.trim().length >= 3 && !searching && !places.length && !stops.length && <li className="px-3 py-2 text-[12.5px] text-[var(--muted)]">Sonuç yok</li>}
        </ul>
      )}
    </div>
  )
}

function Suggestion({ icon, title, detail, onPick }: { icon: typeof Gps01Icon; title: string; detail?: string; onPick: () => void }) {
  return (
    <li role="option" aria-selected={false}>
      <button
        type="button"
        // Pick on pointer down: the input's blur would close the list before a click.
        onMouseDown={(e) => {
          e.preventDefault()
          onPick()
        }}
        onClick={onPick}
        className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-[var(--hairline)]"
      >
        <span className="shrink-0 text-[var(--muted)]">
          <Icon icon={icon} size={17} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-medium">{title}</span>
          {detail && <span className="block truncate text-[12px] text-[var(--muted)]">{detail}</span>}
        </span>
      </button>
    </li>
  )
}

// ── Results ──────────────────────────────────────────────────────────────────

function CatchChip({ c, first }: { c: Catch; first: boolean }) {
  const v = VERDICT[c.verdict]
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${v.tone}`} title="Yetişme ihtimali">
      {first ? 'Yetişme' : 'Aktarma'}: {v.label} %{Math.round(c.probability * 100)}
    </span>
  )
}

function OptionCard({ it, now, active, onClick }: { it: Itinerary; now: number; active: boolean; onClick: () => void }) {
  const minutes = Math.round((it.end - it.start) / 60_000)
  const buses = it.legs.filter((l): l is BusLeg => l.kind === 'bus')
  const first = buses[0]
  const worst = buses.slice(1).reduce<Catch | null>((w, b) => (!w || b.catch.probability < w.probability ? b.catch : w), null)
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex w-full flex-col gap-2 rounded-[20px] border p-3.5 text-left transition-[border-color,background-color] ${
        active ? 'border-[color-mix(in_srgb,var(--accent)_55%,transparent)] bg-[color-mix(in_srgb,var(--accent)_8%,var(--surface-strong))]' : 'border-[var(--hairline)] bg-[var(--surface-strong)] hover:border-[color-mix(in_srgb,var(--accent)_30%,transparent)]'
      }`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[22px] leading-none font-bold tabular">{span(minutes)}</span>
        <span className="text-[13px] font-semibold text-[var(--muted)] tabular">
          {clock(it.start)} → {clock(it.end)}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {it.legs.map((l, i) => (
          <span key={i} className="inline-flex items-center gap-1.5">
            {i > 0 && <span className="text-[var(--muted)]">›</span>}
            {l.kind === 'bus' ? (
              <RouteBadge code={l.route} size="sm" />
            ) : (
              <span className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-[var(--muted)] tabular">
                <Icon icon={WalkingIcon} size={15} />
                {Math.max(1, Math.round((l.end - l.start) / 60_000))}
              </span>
            )}
          </span>
        ))}
      </div>
      {first ? (
        <p className="text-[12.5px] text-[var(--muted)]">
          <span className="font-semibold text-[var(--text)]">{first.route}</span> {prettyName(first.from.name)} durağından{' '}
          <span className="font-semibold text-[var(--text)] tabular">{minutesUntil(first.board, now) < 1 ? 'şimdi' : `${span(minutesUntil(first.board, now))} sonra`}</span> · {SOURCE[first.source].toLocaleLowerCase('tr-TR')}
        </p>
      ) : (
        <p className="text-[12.5px] text-[var(--muted)]">Yürüyerek {formatDistance(it.walkMeters)}</p>
      )}
      {first && (
        <div className="flex flex-wrap gap-1.5">
          {first.catch.verdict !== 'easy' && <CatchChip c={first.catch} first />}
          {worst && <CatchChip c={worst} first={false} />}
          {it.transfers === 0 && <span className="rounded-full bg-[var(--hairline)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)]">Aktarmasız</span>}
          {it.leaveBy && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--hairline)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)]">
              <Icon icon={Clock01Icon} size={12} /> En geç {clock(it.leaveBy)}'de çık
            </span>
          )}
        </div>
      )}
    </button>
  )
}

function Steps({ it, now }: { it: Itinerary; now: number }) {
  let busIndex = -1
  return (
    <section aria-label="Adım adım">
      <SectionTitle>Adım adım</SectionTitle>
      <ol className="flex flex-col px-4">
        {it.legs.map((l, i) => {
          if (l.kind === 'walk') {
            return (
              <li key={i} className="flex gap-3 py-2">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--hairline)] text-[var(--muted)]">
                  <Icon icon={WalkingIcon} size={17} />
                </span>
                <div className="min-w-0 flex-1 text-[13.5px]">
                  <p className="font-semibold">
                    {formatDistance(l.meters)} yürü · {Math.max(1, Math.round((l.end - l.start) / 60_000))} dk
                  </p>
                  <p className="truncate text-[12.5px] text-[var(--muted)]">
                    {prettyName(l.to.name)} {i === it.legs.length - 1 ? `· varış ${clock(l.end)}` : ''}
                  </p>
                </div>
              </li>
            )
          }
          busIndex++
          const color = routeColor(l.route)
          const isFirst = busIndex === 0
          return (
            <li key={i} className="flex gap-3 py-2">
              <span className="relative flex w-8 shrink-0 justify-center">
                <span className="absolute inset-y-1 w-1 rounded-full" style={{ background: color }} />
                <span className="relative z-10 mt-0.5">
                  <RouteBadge code={l.route} size="sm" />
                </span>
              </span>
              <div className="min-w-0 flex-1 text-[13.5px]">
                <p className="truncate font-semibold">{prettyName(l.headSign) || `${l.route} numaralı hat`}</p>
                <p className="text-[12.5px] text-[var(--muted)] tabular">
                  <span className="font-semibold text-[var(--text)]">{clock(l.board)}</span> {prettyName(l.from.name)} durağından bin
                </p>
                <p className="text-[12px] text-[var(--muted)]">
                  {SOURCE[l.source]}
                  {l.plate ? ` · ${l.plate}` : ''} · ±{Math.max(1, Math.round(l.sigma / 60))} dk
                </p>
                <div className={`mt-1.5 rounded-xl px-2.5 py-2 text-[12.5px] ${VERDICT[l.catch.verdict].tone}`}>
                  <p className="font-semibold">
                    {isFirst ? 'Durağa yetişme' : 'Aktarma'}: {VERDICT[l.catch.verdict].label} · %{Math.round(l.catch.probability * 100)}
                  </p>
                  <p className="opacity-90">
                    {l.catch.slack >= 0 ? `Otobüsten ~${span(l.catch.slack / 60)} önce durakta olursun` : `Otobüs sen gelmeden ~${span(-l.catch.slack / 60)} önce geçebilir`}
                    {l.catch.nextAt && ` · kaçırırsan sonraki ${clock(l.catch.nextAt)} (+${span((l.catch.nextAt - l.board) / 60_000)})`}
                  </p>
                </div>
                <p className="mt-1.5 text-[12.5px] text-[var(--muted)] tabular">
                  {l.stops} durak · <span className="font-semibold text-[var(--text)]">{clock(l.alight)}</span> {prettyName(l.to.name)} durağında in
                </p>
              </div>
            </li>
          )
        })}
      </ol>
      {it.legs.some((l) => l.kind === 'bus' && l.source === 'schedule') && (
        <p className="px-4 text-[11.5px] text-[var(--muted)]">
          "Tarifeye göre" olan otobüsler için henüz canlı araç görünmüyor; süre tarifeden ve öğrenilen yol süresinden tahmin edildi. Şu an: {clock(now)}.
        </p>
      )}
    </section>
  )
}
