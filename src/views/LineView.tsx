import {
  Alert02Icon,
  Analytics01Icon,
  Bus01Icon,
  Calendar03Icon,
  DashboardSpeed02Icon,
  InformationCircleIcon,
  Location04Icon,
  Navigation03Icon,
  SignalNo01Icon,
  TrafficLightIcon,
} from '@hugeicons/core-free-icons'
import { useEffect, useMemo, useRef, useState } from 'react'

import { GlassButton, GlassTabs } from '@/components/liquid-glass'
import { GlassPopover, GlassPopoverContent, GlassPopoverDescription, GlassPopoverTitle, GlassPopoverTrigger } from '@/components/liquid-glass/glass-popover'
import { DetailHeader, Empty, ErrorNote, FavoriteButton, Icon, LiveDot, Notice, PhaseBadge, RouteBadge, SectionTitle, SkeletonRows } from '@/components/ui'
import { useApp, useScene } from '@/app/context'
import { api } from '@/lib/api'
import { routeColor } from '@/lib/colors'
import { elapsedSince, etaTo, lineEtas, progress, typicalKmh, type StopEta } from '@/lib/eta'
import { favorites, useFavorites } from '@/lib/favorites'
import { distance } from '@/lib/geo'
import {
  ago,
  clock,
  compass,
  dayKey,
  formatDistance,
  formatEta,
  formatSpeed,
  minutesUntil,
  nextDeparture,
  PHASE_LABEL,
  prettyName,
  span,
  TRAFFIC_COLOR,
  TRAFFIC_LABEL,
  todaySchedule,
} from '@/lib/format'
import { useGeo, useNow, usePolling } from '@/lib/hooks'
import { back, navigate } from '@/lib/router'
import type { Departure, LineDetail, LineStop, Schedule, Vehicle } from '@/lib/types'

import { Amenities } from './Arrivals'

type Props = { code: string; dir: '0' | '1'; vehicleId?: string; stopId?: string }

/** The stop a position along the line is at or just past. */
export function stopAround(line: LineDetail, along: number | null): LineStop | null {
  if (along === null) return null
  let found: LineStop | null = line.stops[0] ?? null
  for (const s of line.stops) if (s.along <= along + 30) found = s
  return found
}

export function LineView({ code, dir, vehicleId, stopId }: Props) {
  const { routes, map, expand, traffic } = useApp()
  useFavorites()
  const now = useNow(5000)
  const lineKey = `${code}|${dir}`
  const { data, error, refresh, updatedAt } = usePolling<LineDetail>(`line:${lineKey}`, (signal) => api.line(code, dir, signal), 10_000)
  const info = routes.data?.find((r) => r.code === code)
  const color = routeColor(code)
  const line = data && data.route === code && data.dir === dir ? data : null

  const selected = line?.vehicles.find((v) => v.id === vehicleId) ?? null
  const selectedStop = line?.stops.find((s) => s.id === stopId) ?? null
  const etas = useMemo(() => (line ? lineEtas(line, now) : new Map<string, StopEta[]>()), [line, now])

  const select = (patch: { vehicle?: string | undefined; stop?: string | undefined }) =>
    navigate({ name: 'line', code, dir, vehicle: vehicleId, stop: stopId, ...patch }, { replace: true })

  useScene(
    {
      line: line
        ? {
            key: lineKey,
            color,
            shape: line.shape,
            ahead:
              selected && selected.along !== null
                ? { from: selected.along, to: selectedStop && selectedStop.along > selected.along ? selectedStop.along : line.length }
                : null,
            traffic: traffic ? line.traffic.pieces : null,
          }
        : null,
      stops: (line?.stops ?? []).map((s) => ({
        id: s.id,
        name: prettyName(s.name),
        lat: s.lat,
        lng: s.lng,
        color,
        passed: !!selected && selected.along !== null && s.along < selected.along - 20,
      })),
      catalog: false,
      selectedStop: stopId ?? null,
      vehicles: [...(line?.vehicles ?? []), ...(line?.ghosts ?? [])].map((v) => ({
        id: v.id,
        route: code,
        lat: v.lat,
        lng: v.lng,
        heading: v.heading,
        state: v.state,
        phase: v.phase,
        speedKmh: v.speedKmh,
        along: v.along,
        color,
      })),
      selectedVehicle: vehicleId ?? null,
    },
    [line, vehicleId, stopId, color, lineKey, traffic],
  )

  // Frame the whole line when it first loads, then follow what is selected.
  const framed = useRef('')
  useEffect(() => {
    if (!line || framed.current === lineKey) return
    framed.current = lineKey
    const v = line.vehicles.find((x) => x.id === vehicleId)
    const s = line.stops.find((x) => x.id === stopId)
    if (v) map()?.fitPoints(s ? [v, s] : [v], 16)
    else if (s) map()?.flyTo(s, 16)
    // The scene reaches the map a render later, so hand it the shape itself.
    else map()?.fitLine(line.shape)
  }, [line, lineKey, map, vehicleId, stopId])

  const focusVehicle = (v: Vehicle) => {
    select({ vehicle: v.id === vehicleId ? undefined : v.id })
    if (v.id !== vehicleId) {
      map()?.flyTo(v, 15.5)
      expand('half')
    }
  }

  const fav = favorites.hasLine(code, dir)
  const headSign = prettyName(line?.headSign || info?.directions.find((d) => d.dir === dir)?.name || '')
  const firstDeparture = line?.departures[0] ?? null
  const next = line && !firstDeparture ? nextDeparture(todaySchedule(line.schedule, new Date(now)), new Date(now)) : null
  const onTheWay = line?.vehicles.filter((v) => v.phase === 'service' || v.phase === 'jam' || v.phase === 'stuck').length ?? 0

  return (
    <div className="pb-8">
      <DetailHeader
        onBack={() => back({ name: 'lines' })}
        actions={
          <FavoriteButton
            active={fav}
            label={`${code} numaralı hat`}
            onToggle={() => favorites.toggleLine({ code, dir, name: line?.headSign || info?.name || code })}
          />
        }
      >
        <div className="flex items-center gap-3">
          <RouteBadge code={code} size="lg" />
          <div className="min-w-0">
            <p className="truncate text-[16px] leading-tight font-bold">{headSign || `${code} numaralı hat`}</p>
            <p className="truncate text-[12.5px] text-[var(--muted)] tabular">
              {line ? `${formatDistance(line.length)} · ${line.stops.length} durak` : 'Yükleniyor…'}
            </p>
          </div>
        </div>
      </DetailHeader>

      {info && info.directions.length > 1 && (
        <div className="px-4 pt-1 pb-1">
          <GlassTabs
            aria-label="Yön"
            size="md"
            className="flex w-full [&>[role=radio]]:flex-1"
            value={dir}
            onValueChange={(d) => navigate({ name: 'line', code, dir: d as '0' | '1' }, { replace: true })}
            options={info.directions.map((d) => ({ value: d.dir, label: `→ ${shortEnd(d.name)}` }))}
          />
        </div>
      )}

      {error && !line && <ErrorNote message={error} onRetry={refresh} />}
      {!line && !error && <SkeletonRows count={5} />}

      {line && (
        <>
          <div className="grid grid-cols-3 gap-2 px-4 pt-3">
            <Stat label="Yolda" value={String(onTheWay)} hint={line.vehicles.length > onTheWay ? `+${line.vehicles.length - onTheWay} beklemede` : 'araç'} live={onTheWay > 0} />
            <Stat
              label="Trafik"
              value={line.traffic.level !== null ? TRAFFIC_LABEL[line.traffic.level] : '—'}
              hint={
                line.traffic.level === null
                  ? 'ölçüm yok'
                  : line.traffic.delayMin >= 1
                    ? line.traffic.level === 0
                      ? `yer yer yavaş · +${line.traffic.delayMin} dk`
                      : `+${line.traffic.delayMin} dk gecikme`
                    : 'son 15 dk'
              }
              dot={line.traffic.level !== null ? TRAFFIC_COLOR[line.traffic.level] : undefined}
            />
            <Stat
              label="Sonraki kalkış"
              value={firstDeparture ? clock(firstDeparture.at) : (next?.time ?? '—')}
              hint={
                firstDeparture
                  ? minutesUntil(firstDeparture.at, now) < 1
                    ? 'şimdi'
                    : `${span(minutesUntil(firstDeparture.at, now))} sonra`
                  : next
                    ? `${formatEta(next.inMinutes * 60)} sonra`
                    : 'bugün yok'
              }
            />
          </div>

          <LineAlerts line={line} now={now} onPick={focusVehicle} />
          <OnBoardHint line={line} code={code} dir={dir} />

          <SectionTitle trailing={updatedAt ? `Güncellendi ${ago(updatedAt, now)}` : undefined}>Canlı araçlar</SectionTitle>
          {line.vehicles.length === 0 ? (
            <Empty icon={Bus01Icon} title="Bu yönde şu an araç yok">
              Aşağıda sıradaki kalkışlar ve sefer saatleri var.
            </Empty>
          ) : (
            <div className="scroll-area flex snap-x gap-3 overflow-x-auto px-4 pb-1" style={{ scrollbarWidth: 'none' }}>
              {line.vehicles.map((v) => (
                <VehicleCard key={v.id} v={v} line={line} selected={v.id === vehicleId} onClick={() => focusVehicle(v)} now={now} />
              ))}
            </div>
          )}

          {selected && <VehicleDetail v={selected} line={line} color={color} now={now} stopId={stopId} />}

          <DeparturesSection line={line} now={now} />

          <TrafficSection line={line} />

          <SectionTitle trailing={selected ? `${selected.plate || 'Seçili araç'} için` : 'En yakın araca göre'}>Duraklar</SectionTitle>
          <StopTimeline
            line={line}
            color={color}
            selected={selected}
            selectedStopId={stopId}
            etas={etas}
            now={now}
            onStop={(s) => {
              select({ stop: s.id === stopId ? undefined : s.id })
              if (s.id !== stopId) map()?.flyTo(s, 16)
            }}
          />

          <LearnedSection line={line} />
          <ScheduleSection schedule={line.schedule} now={now} />
        </>
      )}
    </div>
  )
}

/** "BALCALI - TEKNOKENT" → "Teknokent": where that direction ends. */
function shortEnd(name: string) {
  const parts = name.split(/\s+-\s+|\s*–\s*/).filter(Boolean)
  return prettyName(parts.at(-1) ?? name)
}

function Stat({ label, value, hint, live, dot }: { label: string; value: string; hint: string; live?: boolean; dot?: string }) {
  return (
    <div className="rounded-2xl bg-[var(--hairline)] px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--muted)]">
        {live && <LiveDot />}
        {dot && <span className="inline-block size-2 rounded-full" style={{ background: dot }} aria-hidden />}
        {label}
      </p>
      <p className="mt-0.5 truncate text-[19px] leading-tight font-bold tabular">{value}</p>
      <p className="truncate text-[11.5px] text-[var(--muted)]">{hint}</p>
    </div>
  )
}

// ── Warnings: buses people should not wait for, or that are held up ──────────

function LineAlerts({ line, now, onPick }: { line: LineDetail; now: number; onPick: (v: Vehicle) => void }) {
  const items: { key: string; tone: 'warn' | 'danger' | 'info'; icon: typeof Alert02Icon; title: string; body: string; v?: Vehicle }[] = []
  for (const v of line.vehicles) {
    const name = v.plate || `Araç ${v.id}`
    const near = stopAround(line, v.along)
    const minutes = Math.round((now - v.phaseSince) / 60_000)
    if (v.phase === 'leaving') {
      items.push({ key: v.id, tone: 'danger', icon: Alert02Icon, title: `${name} seferden ayrıldı`, body: `${v.note ?? 'Güzergâhtan uzaklaşıyor.'} Bu otobüsü beklemeyin; sıradaki otobüse bakın.`, v })
    } else if (v.phase === 'stuck' && minutes >= 3) {
      items.push({
        key: v.id,
        tone: 'warn',
        icon: TrafficLightIcon,
        title: `${name} ${minutes} dk'dır ilerlemiyor`,
        body: `${v.note ?? 'Duruyor'}${near ? ` · ${prettyName(near.name)} yakınında` : ''}. Varış süreleri buna göre uzar.`,
        v,
      })
    } else if (v.phase === 'jam') {
      items.push({ key: v.id, tone: 'warn', icon: TrafficLightIcon, title: `${name} yoğun trafikte`, body: `${v.note ?? ''}${near ? ` · ${prettyName(near.name)} civarı` : ''}`, v })
    } else if (v.phase === 'offRoute') {
      items.push({ key: v.id, tone: 'info', icon: Alert02Icon, title: `${name} güzergâh dışında`, body: `${v.note ?? ''}. Geçici bir sapma olabilir.`, v })
    }
  }
  for (const g of line.ghosts) {
    const near = stopAround(line, g.along)
    items.push({
      key: `g-${g.id}`,
      tone: 'warn',
      icon: SignalNo01Icon,
      title: `${g.plate || `Araç ${g.id}`} canlı yayından düştü`,
      body: `Son konum ${ago(g.lostSince ?? g.phaseSince, now)}${near ? `, ${prettyName(near.name)} yakınında` : ''}. Gelebilir ama şu an izlenemiyor.`,
    })
  }
  if (!items.length) return null
  return (
    <div className="flex flex-col gap-2 px-4 pt-3" role="status">
      {items.slice(0, 3).map((it) => (
        <button key={it.key} type="button" className="text-left" onClick={() => it.v && onPick(it.v)} disabled={!it.v}>
          <Notice tone={it.tone} icon={it.icon} title={it.title}>
            {it.body}
          </Notice>
        </button>
      ))}
      {items.length > 3 && <p className="px-1 text-[12px] text-[var(--muted)]">+{items.length - 3} uyarı daha</p>}
    </div>
  )
}

/** "Are you on this bus?" when the phone is right next to one of the line's buses. */
function OnBoardHint({ line, code, dir }: { line: LineDetail; code: string; dir: '0' | '1' }) {
  const geo = useGeo()
  const pos = geo.position
  const bus = useMemo(() => {
    if (!pos || pos.accuracy > 80) return null
    let best: { v: Vehicle; d: number } | null = null
    for (const v of line.vehicles) {
      if (v.phase !== 'service' && v.phase !== 'jam' && v.phase !== 'stuck' && v.phase !== 'terminal') continue
      const d = distance(pos, v)
      if (d < 70 && (!best || d < best.d)) best = { v, d }
    }
    return best?.v ?? null
  }, [line, pos])
  if (!bus) return null
  return (
    <div className="px-4 pt-3">
      <Notice
        icon={Navigation03Icon}
        title={`${bus.plate || 'Bu otobüs'} içinde misin?`}
        action={
          <GlassButton size="sm" material="tinted" className="bg-[var(--accent)] text-white" onClick={() => navigate({ name: 'ride', code, dir, vehicle: bus.id })}>
            Yolculuk
          </GlassButton>
        }
      >
        Konumun bu otobüsle aynı yerde. İneceğin durağı seç, varışa ne kadar kaldığını izle.
      </Notice>
    </div>
  )
}

// ── Next departures from the first stop ──────────────────────────────────────

function departureText(d: Departure, now: number): { title: string; detail: string } {
  const plate = d.plate ?? 'Bir otobüs'
  const slot = d.scheduled ? `Tarife ${d.scheduled}` : 'Tarifede yok'
  const late = d.delayMin && d.delayMin >= 2 ? ` · ${d.delayMin} dk gecikmeli` : ''
  if (d.source === 'terminal') {
    const waited = d.waitingSince ? Math.round((now - d.waitingSince) / 60_000) : null
    return { title: `${plate} ilk durakta bekliyor`, detail: `${waited !== null && waited >= 1 ? `${waited} dk'dır bekliyor · ` : ''}${slot}${late}` }
  }
  if (d.source === 'incoming') {
    return { title: `${plate} diğer yönü bitiriyor`, detail: `Terminale ~${span((d.arrivesIn ?? 0) / 60)} · mola sonrası kalkar · ${slot}${late}` }
  }
  return { title: 'Tarifeye göre kalkış', detail: 'Bu sefer için henüz araç görünmüyor' }
}

function DeparturesSection({ line, now }: { line: LineDetail; now: number }) {
  if (!line.departures.length) return null
  const first = line.stops[0]
  return (
    <section aria-label="İlk duraktan kalkışlar">
      <SectionTitle trailing={first ? prettyName(first.name) : undefined}>İlk duraktan kalkışlar</SectionTitle>
      <ul className="flex flex-col gap-1 px-2">
        {line.departures.slice(0, 4).map((d, i) => {
          const t = departureText(d, now)
          const m = minutesUntil(d.at, now)
          return (
            <li key={`${d.at}-${i}`} className="flex items-center gap-3 rounded-2xl px-3 py-2.5">
              <div className="w-14 shrink-0 text-center leading-tight">
                <p className="text-[16px] font-bold tabular">{clock(d.at)}</p>
                <p className="text-[11.5px] text-[var(--muted)] tabular">{m < 1 ? 'şimdi' : `${span(m)}`}</p>
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-semibold">{t.title}</p>
                <p className="truncate text-[12px] text-[var(--muted)]">{t.detail}</p>
              </div>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  d.source === 'terminal' ? 'bg-sky-500/14 text-sky-700 dark:text-sky-300' : d.source === 'incoming' ? 'bg-violet-500/14 text-violet-700 dark:text-violet-300' : 'bg-[var(--hairline)] text-[var(--muted)]'
                }`}
              >
                {d.source === 'terminal' ? 'Hazır' : d.source === 'incoming' ? 'Yolda' : 'Tarife'}
              </span>
            </li>
          )
        })}
      </ul>
      <p className="px-4 pt-1 text-[11.5px] leading-relaxed text-[var(--muted)]">
        Kalkış, durakta bekleyen ya da diğer yönü bitirmekte olan otobüse ve öğrenilen mola süresine göre tahmin edilir.
      </p>
    </section>
  )
}

// ── Traffic on the line ──────────────────────────────────────────────────────

function TrafficSection({ line }: { line: LineDetail }) {
  const t = line.traffic
  return (
    <section aria-label="Hat üzerindeki trafik">
      <SectionTitle trailing={t.coverage > 0 ? `Hattın %${Math.round(t.coverage * 100)}'i ölçüldü` : undefined}>Hat üzerindeki trafik</SectionTitle>
      <div className="px-4">
        {/* The line as a bar from first to last stop, coloured where buses measured it. */}
        <div className="relative h-2.5 overflow-hidden rounded-full bg-[var(--hairline)]" aria-hidden>
          {t.pieces.map((p) => (
            <span
              key={p.from}
              className="absolute inset-y-0"
              style={{ left: `${(p.from / line.length) * 100}%`, width: `${Math.max(0.6, ((p.to - p.from) / line.length) * 100)}%`, background: TRAFFIC_COLOR[p.level] }}
            />
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-[var(--muted)]">
          <span className="truncate">{prettyName(line.stops[0]?.name ?? '')}</span>
          <span className="truncate">{prettyName(line.stops.at(-1)?.name ?? '')}</span>
        </div>
        {t.level === null ? (
          <p className="pt-2 text-[12.5px] text-[var(--muted)]">Son 15 dakikada bu hattın geçtiği yollarda ölçüm yapan otobüs olmadı.</p>
        ) : t.slow.length ? (
          <ul className="mt-2 flex flex-col gap-1.5">
            {t.slow.map((s, i) => (
              <li key={i} className="flex items-center gap-2 text-[13px]">
                <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: TRAFFIC_COLOR[s.level] }} aria-hidden />
                <span className="min-w-0 flex-1 truncate">
                  {prettyName(s.from)} → {prettyName(s.to)}
                </span>
                <span className="shrink-0 font-semibold tabular">{s.kmh} km/sa</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="pt-2 text-[12.5px] text-[var(--muted)]">Ölçülen yerlerde yoğunluk yok.</p>
        )}
        <p className="pt-2 text-[11.5px] leading-relaxed text-[var(--muted)]">
          Trafik, bu yoldan geçen tüm hatların otobüslerinin son 15 dakikada ölçülen hızından ve o yolun alışılmış hızından hesaplanır.
        </p>
      </div>
    </section>
  )
}

// ── Buses ────────────────────────────────────────────────────────────────────

function VehicleCard({ v, line, selected, onClick, now }: { v: Vehicle; line: LineDetail; selected: boolean; onClick: () => void; now: number }) {
  const nextIdx = line.stops.findIndex((s) => s.id === v.nextStopId)
  const nextStop = nextIdx >= 0 ? line.stops[nextIdx] : null
  const eta = nextIdx >= 0 ? etaTo(v, nextIdx, elapsedSince(line, now)) : null
  const p = progress(v, line.length)
  const departureOf = v.phase === 'terminal' ? line.departures.find((d) => d.vehicleId === v.id) : undefined
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`flex w-[232px] shrink-0 snap-start flex-col gap-2 rounded-[20px] border p-3.5 text-left transition-[border-color,background-color,box-shadow] ${
        selected
          ? 'border-[color-mix(in_srgb,var(--c)_55%,transparent)] bg-[color-mix(in_srgb,var(--c)_10%,var(--surface-strong))] shadow-[0_8px_24px_-12px_var(--c)]'
          : 'border-[var(--hairline)] bg-[var(--surface-strong)] hover:border-[color-mix(in_srgb,var(--c)_35%,transparent)]'
      }`}
      style={{ '--c': routeColor(v.route) } as React.CSSProperties}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[12.5px] font-semibold tracking-wide text-[var(--muted)] tabular">{v.plate || `Araç ${v.id}`}</span>
        <PhaseBadge phase={v.phase} since={v.phaseSince} now={now} />
      </div>
      <div className="flex items-end gap-2">
        <span className="text-[28px] leading-none font-bold tracking-tight tabular">{v.speedKmh ?? '—'}</span>
        <span className="pb-0.5 text-[12.5px] font-medium text-[var(--muted)]">km/sa</span>
        <span className="ml-auto inline-flex items-center gap-1 pb-0.5 text-[12px] font-semibold text-[var(--muted)]">
          <span className="inline-block transition-transform duration-700" style={{ transform: `rotate(${v.heading}deg)` }} aria-hidden>
            ↑
          </span>
          {compass(v.heading)}
        </span>
      </div>
      <p className="truncate text-[12.5px] text-[var(--muted)]">
        {v.phase === 'terminal' ? (
          <>{departureOf ? `Tahmini kalkış ${clock(departureOf.at)} · ${minutesUntil(departureOf.at, now) < 1 ? 'şimdi' : span(minutesUntil(departureOf.at, now))}` : 'Kalkış saati belli değil'}</>
        ) : nextStop && v.phase !== 'leaving' && v.phase !== 'arrived' ? (
          <>
            Sıradaki: <span className="font-semibold text-[var(--text)]">{prettyName(nextStop.name)}</span>
            {eta !== null && ` · ${formatEta(eta)}`}
          </>
        ) : (
          (v.note ?? PHASE_LABEL[v.phase])
        )}
      </p>
      <div className="relative h-1.5 rounded-full bg-[var(--hairline)]" aria-label={`Güzergâhın yüzde ${Math.round(p * 100)} kadarı geride`}>
        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${p * 100}%`, background: 'var(--c)' }} />
      </div>
    </button>
  )
}

function VehicleDetail({ v, line, color, now, stopId }: { v: Vehicle; line: LineDetail; color: string; now: number; stopId?: string }) {
  const remaining = v.along !== null ? line.length - v.along : null
  const stopsLeft = v.along !== null ? line.stops.filter((s) => s.along > v.along! + 20).length : null
  const canRide = v.phase === 'service' || v.phase === 'jam' || v.phase === 'stuck' || v.phase === 'terminal'
  const target = stopId && line.stops.find((s) => s.id === stopId && (v.along === null || s.along > v.along)) ? stopId : undefined
  return (
    <div className="mx-4 mt-3 rounded-[22px] border border-[var(--hairline)] bg-[var(--surface-strong)] p-4" style={{ '--c': color } as React.CSSProperties}>
      <div className="flex items-start gap-3">
        <div className="grid size-11 shrink-0 place-items-center rounded-2xl text-white" style={{ background: color }}>
          <Icon icon={DashboardSpeed02Icon} size={22} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-[15px] font-bold">
            {v.plate || `Araç ${v.id}`}
            <PhaseBadge phase={v.phase} since={v.phaseSince} now={now} />
          </p>
          <p className="flex flex-wrap items-center gap-x-2 text-[12.5px] text-[var(--muted)]">
            {v.note ?? PHASE_LABEL[v.phase]} · konum {v.fixAge < 5 ? 'az önce' : `${v.fixAge} sn önce`} değişti
            <Amenities accessible={v.accessible} ac={v.ac} bike={v.bike} />
          </p>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-[var(--hairline)] py-2">
          <dt className="text-[11px] text-[var(--muted)]">Hız</dt>
          <dd className="text-[15px] font-bold tabular">{formatSpeed(v.speedKmh)}</dd>
        </div>
        <div className="rounded-xl bg-[var(--hairline)] py-2">
          <dt className="text-[11px] text-[var(--muted)]">Yön</dt>
          <dd className="text-[15px] font-bold tabular">
            {v.heading}° {compass(v.heading)}
          </dd>
        </div>
        <div className="rounded-xl bg-[var(--hairline)] py-2">
          <dt className="text-[11px] text-[var(--muted)]">Kalan</dt>
          <dd className="text-[15px] font-bold tabular">{remaining !== null ? formatDistance(remaining) : '—'}</dd>
        </div>
      </dl>
      {v.trip?.departedAt && (
        <p className="mt-3 text-[12.5px] text-[var(--muted)] tabular">
          İlk duraktan {clock(v.trip.departedAt)}'de kalktı
          {v.trip.scheduled && ` · tarife ${v.trip.scheduled}`}
          {v.trip.delayMin !== null && v.trip.delayMin >= 2 && <span className="font-semibold text-amber-600 dark:text-amber-400"> · {v.trip.delayMin} dk geç</span>}
          {v.trip.delayMin !== null && v.trip.delayMin < 2 && ' · zamanında'}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-[var(--muted)] tabular">{stopsLeft !== null ? `Son durağa ${stopsLeft} durak` : 'Güzergâhla eşleşmedi'}</p>
        <div className="flex items-center gap-2">
          <SpeedInfo />
          {canRide && (
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-[var(--accent)] text-white"
              onClick={() => navigate({ name: 'ride', code: line.route, dir: line.dir, vehicle: v.id, stop: target })}
              icon={<Icon icon={Navigation03Icon} size={16} />}
              iconPosition="start"
            >
              Bu otobüsteyim
            </GlassButton>
          )}
        </div>
      </div>
    </div>
  )
}

/** Explains, in a popover, where the speed, heading and minutes come from. */
function SpeedInfo() {
  return (
    <GlassPopover>
      <GlassPopoverTrigger className="h-8 gap-1.5 px-3 text-[12.5px] font-semibold">
        <Icon icon={InformationCircleIcon} size={16} /> Nasıl hesaplanıyor?
      </GlassPopoverTrigger>
      <GlassPopoverContent className="w-80 max-w-[calc(100vw-2rem)] p-4 text-[13px] leading-relaxed">
        <GlassPopoverTitle className="text-[15px] font-bold">Hız, durum ve varış süresi</GlassPopoverTitle>
        <GlassPopoverDescription className="mt-2 flex flex-col gap-2 text-[12.5px]">
          <span>
            <b>Hız:</b> Her yeni GPS konumu güzergâh çizgisine izdüşürülür; iki konum arasında yol boyunca gidilen mesafe aradaki süreye bölünür, sıçramalar atılır ve sonuç yumuşatılır.
          </span>
          <span>
            <b>Durum:</b> İlk durakta bekleme, trafikte durma (durak dışında 90 sn+), yavaş ilerleme (3 dk'da 300 m'den az), güzergâhtan uzaklaşma ve yayından düşme konum geçmişinden çıkarılır.
          </span>
          <span>
            <b>Varış:</b> Sunucu her iki durak arası süreyi otobüsler geçtikçe ölçer ve saat saat öğrenir. Tahmin; son 25 dakikada bu hattın otobüslerinin aynı aralıkta harcadığı süre, o saatin alışılmış süresi ve otobüsün kendi hızının karışımıdır. Veri yokken tipik hız (~{typicalKmh()} km/sa) ve durak başına 15 sn kullanılır.
          </span>
        </GlassPopoverDescription>
      </GlassPopoverContent>
    </GlassPopover>
  )
}

// ── Stops ────────────────────────────────────────────────────────────────────

function StopTimeline({
  line,
  color,
  selected,
  selectedStopId,
  etas,
  now,
  onStop,
}: {
  line: LineDetail
  color: string
  selected: Vehicle | null
  selectedStopId?: string
  etas: Map<string, StopEta[]>
  now: number
  onStop: (s: LineStop) => void
}) {
  // Buses sit between the stop they passed and the next one.
  const busesAfter = useMemo(() => {
    const m = new Map<number, Vehicle[]>()
    for (const v of [...line.vehicles, ...line.ghosts]) {
      if (v.along === null) continue
      let i = -1
      for (let k = 0; k < line.stops.length; k++) if (line.stops[k].along <= v.along + 15) i = k
      const list = m.get(i) ?? []
      list.push(v)
      m.set(i, list)
    }
    return m
  }, [line])

  const selRef = useRef<HTMLLIElement>(null)
  useEffect(() => {
    selRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selectedStopId])

  const elapsed = elapsedSince(line, now)

  return (
    <ol className="relative px-4">
      {busesAfter.get(-1)?.map((v) => <BusInTimeline key={v.id} v={v} color={color} now={now} />)}
      {line.stops.map((s, i) => {
        const passed = !!selected && selected.along !== null && s.along < selected.along - 20
        const first = etas.get(s.id)?.[0]
        const eta = selected ? etaTo(selected, i, elapsed) : (first?.seconds ?? null)
        const planned = !selected && !!first?.planned
        const isSel = s.id === selectedStopId
        const isFirst = i === 0
        const isLast = i === line.stops.length - 1
        return (
          <li key={`${s.id}-${i}`} ref={isSel ? selRef : undefined}>
            <button
              type="button"
              onClick={() => onStop(s)}
              aria-current={isSel ? 'location' : undefined}
              className={`group relative flex w-full items-center gap-3 rounded-xl py-2 pr-2 text-left transition-colors ${isSel ? 'bg-[var(--hairline)]' : 'hover:bg-[var(--hairline)]'}`}
            >
              <span className="relative flex w-7 shrink-0 justify-center self-stretch" aria-hidden>
                <span
                  className="absolute w-1"
                  style={{ background: color, opacity: passed ? 0.3 : 1, top: isFirst ? '50%' : '-8px', bottom: isLast ? '50%' : '-8px' }}
                />
                <span
                  className="relative z-10 my-auto rounded-full border-[3px] bg-[var(--surface-strong)]"
                  style={{ borderColor: color, opacity: passed ? 0.45 : 1, width: isFirst || isLast || isSel ? 16 : 12, height: isFirst || isLast || isSel ? 16 : 12 }}
                />
              </span>
              <span className={`min-w-0 flex-1 ${passed ? 'opacity-50' : ''}`}>
                <span className={`block truncate text-[14px] ${isFirst || isLast || isSel ? 'font-bold' : 'font-medium'}`}>{prettyName(s.name)}</span>
                {s.routes.length > 1 && <span className="block truncate text-[11.5px] text-[var(--muted)]">Aktarma: {s.routes.filter((r) => r !== line.route).slice(0, 6).join(', ')}</span>}
              </span>
              {!passed && eta !== null && !isFirst && (
                <span
                  title={planned ? 'Henüz kalkmamış otobüs: kalkış + yol süresi' : undefined}
                  className={`shrink-0 rounded-lg px-2 py-0.5 text-[12.5px] font-semibold tabular ${
                    eta < 60 ? 'bg-emerald-500/14 text-emerald-700 dark:text-emerald-300' : planned ? 'border border-dashed border-[var(--hairline)] text-[var(--muted)]' : 'bg-[var(--hairline)]'
                  }`}
                >
                  {eta < 60 ? 'Geliyor' : `~${formatEta(eta)}`}
                </span>
              )}
            </button>
            {isSel && (
              <div className="flex gap-2 pb-2 pl-10">
                <GlassButton size="sm" onClick={() => navigate({ name: 'stop', id: s.id })} icon={<Icon icon={Location04Icon} size={16} />} iconPosition="start">
                  Durağa gelenler
                </GlassButton>
              </div>
            )}
            {busesAfter.get(i)?.map((v) => <BusInTimeline key={v.id} v={v} color={color} now={now} highlighted={v.id === selected?.id} />)}
          </li>
        )
      })}
    </ol>
  )
}

function BusInTimeline({ v, color, now, highlighted = false }: { v: Vehicle; color: string; now: number; highlighted?: boolean }) {
  const faded = v.phase === 'lost' || v.phase === 'leaving'
  return (
    <div className={`flex items-center gap-3 py-1 ${faded ? 'opacity-55' : ''}`}>
      <span className="relative flex w-7 shrink-0 justify-center self-stretch" aria-hidden>
        <span className="absolute inset-y-[-4px] w-1" style={{ background: color }} />
        <span
          className={`relative z-10 grid size-7 place-items-center rounded-full text-white shadow-md ring-2 ring-white dark:ring-neutral-900 ${highlighted ? 'scale-110' : ''}`}
          style={{ background: faded ? '#8a919e' : color }}
        >
          <Icon icon={v.phase === 'lost' ? SignalNo01Icon : Bus01Icon} size={15} strokeWidth={2} />
        </span>
      </span>
      <span className="flex min-w-0 items-center gap-2 text-[12.5px] font-semibold text-[var(--muted)] tabular">
        <span className="truncate">{v.plate || 'Araç'}</span>
        {v.phase === 'service' ? <span>{v.speedKmh !== null ? `${v.speedKmh} km/sa` : ''}</span> : <PhaseBadge phase={v.phase} since={v.phaseSince} now={now} />}
      </span>
    </div>
  )
}

// ── What the collector has learnt ────────────────────────────────────────────

function LearnedSection({ line }: { line: LineDetail }) {
  const s = line.stats
  const empty = s.tripMinutes === null && s.delayMinutes === null && s.layoverMinutes === null && s.observations === 0
  return (
    <section aria-label="Bu hat hakkında öğrenilenler">
      <SectionTitle trailing={s.observations ? `${s.observations.toLocaleString('tr-TR')} ölçüm` : undefined}>Öğrenilenler</SectionTitle>
      {empty ? (
        <div className="px-4">
          <Notice icon={Analytics01Icon} title="Veri toplanıyor">
            Sunucu çalıştıkça her durak arası süre, sefer süresi, ilk duraktaki mola ve kalkış gecikmesi kaydedilir; tahminler zamanla bu hatta özel hale gelir.
          </Notice>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 px-4">
          <Learned label="Uçtan uca" value={s.tripMinutes !== null ? `${s.tripMinutes} dk` : '—'} hint={s.tripSamples ? `${s.tripSamples} seferden, bu saatlerde` : 'henüz tam sefer yok'} />
          <Learned label="Kalkış gecikmesi" value={s.delayMinutes !== null ? (s.delayMinutes <= 0 ? 'Zamanında' : `+${s.delayMinutes} dk`) : '—'} hint="tarifeye göre, tipik" />
          <Learned label="İlk durakta mola" value={s.layoverMinutes !== null ? `${s.layoverMinutes} dk` : '—'} hint="iki sefer arası, tipik" />
          <Learned label="Bugünkü sefer" value={String(s.todayTrips)} hint="baştan sona izlenen" />
        </div>
      )}
    </section>
  )
}

function Learned({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-2xl bg-[var(--hairline)] px-3 py-2.5">
      <p className="text-[11.5px] font-medium text-[var(--muted)]">{label}</p>
      <p className="mt-0.5 text-[17px] leading-tight font-bold tabular">{value}</p>
      <p className="truncate text-[11.5px] text-[var(--muted)]">{hint}</p>
    </div>
  )
}

function ScheduleSection({ schedule, now }: { schedule: Schedule; now: number }) {
  const [day, setDay] = useState<keyof Schedule>(() => dayKey(new Date(now)))
  const times = schedule[day]
  const today = day === dayKey(new Date(now))
  const next = today ? nextDeparture(times, new Date(now))?.time : undefined
  const nowMin = new Date(now).getHours() * 60 + new Date(now).getMinutes()
  if (!schedule.weekday.length && !schedule.saturday.length && !schedule.sunday.length) return null
  return (
    <section aria-label="Sefer saatleri">
      <SectionTitle trailing="İlk duraktan kalkış">Sefer saatleri</SectionTitle>
      <div className="px-4">
        <GlassTabs
          aria-label="Gün"
          size="sm"
          value={day}
          onValueChange={setDay}
          options={[
            { value: 'weekday', label: 'Hafta içi' },
            { value: 'saturday', label: 'Cumartesi' },
            { value: 'sunday', label: 'Pazar' },
          ]}
        />
        {times.length === 0 ? (
          <p className="py-4 text-[13px] text-[var(--muted)]">Bu gün sefer yok.</p>
        ) : (
          <ul className="mt-3 grid grid-cols-5 gap-1.5 sm:grid-cols-6">
            {times.map((t) => {
              const [h, m] = t.split(':').map(Number)
              const past = today && h * 60 + m < nowMin
              const isNext = t === next
              return (
                <li
                  key={t}
                  className={`rounded-lg py-1.5 text-center text-[13px] font-semibold tabular ${
                    isNext ? 'bg-[var(--accent)] text-white' : past ? 'text-[var(--muted)] opacity-50' : 'bg-[var(--hairline)]'
                  }`}
                >
                  {t}
                </li>
              )
            })}
          </ul>
        )}
        <p className="mt-3 flex items-center gap-1.5 text-[11.5px] text-[var(--muted)]">
          <Icon icon={Calendar03Icon} size={14} /> Saatler Kentkart sefer planından alınır; trafik nedeniyle değişebilir.
        </p>
      </div>
    </section>
  )
}
