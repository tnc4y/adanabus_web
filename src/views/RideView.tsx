import { Alert02Icon, Flag01Icon, Location01Icon, Navigation03Icon, Notification03Icon, SignalNo01Icon, TrafficLightIcon } from '@hugeicons/core-free-icons'
import { useEffect, useMemo, useRef, useState } from 'react'

import { GlassButton } from '@/components/liquid-glass'
import { DetailHeader, Empty, ErrorNote, Icon, Notice, PhaseBadge, RouteBadge, SectionTitle, SkeletonRows } from '@/components/ui'
import { useApp, useScene } from '@/app/context'
import { api } from '@/lib/api'
import { routeColor } from '@/lib/colors'
import { elapsedSince, etaSigma, etaTo } from '@/lib/eta'
import { distance } from '@/lib/geo'
import { clock, formatDistance, formatEta, formatSpeed, PHASE_LABEL, prettyName } from '@/lib/format'
import { useGeo, useNow, usePolling } from '@/lib/hooks'
import { back, navigate } from '@/lib/router'
import type { LineDetail } from '@/lib/types'

type Props = { code: string; dir: '0' | '1'; vehicleId: string; stopId?: string }

/**
 * "I am on this bus": pick the stop to get off at, then watch the time to it count down,
 * with a heads-up one stop before (vibration and, if allowed, a notification).
 */
export function RideView({ code, dir, vehicleId, stopId }: Props) {
  const { map } = useApp()
  const now = useNow(1000)
  const geo = useGeo()
  const { data, error, refresh } = usePolling<LineDetail>(`ride:${code}|${dir}`, (signal) => api.line(code, dir, signal), 10_000)
  const line = data && data.route === code && data.dir === dir ? data : null
  const color = routeColor(code)
  const bus = line?.vehicles.find((v) => v.id === vehicleId) ?? line?.ghosts.find((v) => v.id === vehicleId) ?? null
  const destIdx = line && stopId ? line.stops.findIndex((s) => s.id === stopId) : -1
  const dest = destIdx >= 0 ? line!.stops[destIdx] : null
  const [follow, setFollow] = useState(true)

  // Where the ride started on the line, for the progress bar.
  const startAlong = useRef<number | null>(null)
  if (startAlong.current === null && bus?.along != null) startAlong.current = bus.along

  const elapsed = line ? elapsedSince(line, now) : 0
  const eta = bus && destIdx >= 0 ? etaTo(bus, destIdx, elapsed) : null
  const sigma = bus && destIdx >= 0 ? etaSigma(bus, destIdx) : null
  const arrived = !!bus && !!dest && bus.along !== null && bus.along >= dest.along - 30
  const ahead = useMemo(() => (line && bus?.along != null ? line.stops.map((s, i) => ({ s, i })).filter(({ s }) => s.along > bus.along! + 15) : (line?.stops.map((s, i) => ({ s, i })) ?? [])), [line, bus])
  const between = dest ? ahead.filter(({ i }) => i <= destIdx) : []
  const stopsLeft = between.length

  useScene(
    {
      line: line
        ? {
            key: `${code}|${dir}`,
            color,
            shape: line.shape,
            ahead: bus?.along != null && dest ? { from: bus.along, to: dest.along } : null,
          }
        : null,
      stops: (line?.stops ?? []).map((s) => ({ id: s.id, name: prettyName(s.name), lat: s.lat, lng: s.lng, color, passed: bus?.along != null && s.along < bus.along - 20 })),
      catalog: false,
      selectedStop: dest?.id ?? null,
      vehicles: bus ? [{ id: bus.id, route: code, lat: bus.lat, lng: bus.lng, heading: bus.heading, state: bus.state, phase: bus.phase, speedKmh: bus.speedKmh, along: bus.along, color }] : [],
      selectedVehicle: bus?.id ?? null,
    },
    [line, bus?.id, bus?.lat, bus?.lng, dest?.id, color],
  )

  // Keep the bus (and the stop) in view while following; frame both again for a new stop.
  const lastFix = useRef('')
  useEffect(() => {
    lastFix.current = ''
  }, [dest?.id])
  useEffect(() => {
    if (!bus || !follow) return
    const key = `${bus.lat.toFixed(5)},${bus.lng.toFixed(5)}`
    if (key === lastFix.current) return
    const first = lastFix.current === ''
    lastFix.current = key
    if (first && dest) map()?.fitPoints([bus, dest], 16)
    else map()?.flyTo(bus, Math.max(map()?.map.getZoom() ?? 15, 14.5))
  }, [bus, dest, follow, map])

  // Heads-up one stop before the destination, and on arrival.
  const warned = useRef<'none' | 'soon' | 'here'>('none')
  useEffect(() => {
    if (!dest) return
    const stage = arrived ? 'here' : stopsLeft === 1 || (eta !== null && eta < 75) ? 'soon' : 'none'
    if (stage === 'none' || stage === warned.current || (warned.current === 'here' && stage === 'soon')) return
    warned.current = stage
    const title = stage === 'here' ? 'Durağına geldin' : 'İnmeye hazırlan'
    const body = stage === 'here' ? prettyName(dest.name) : `Sıradaki durak: ${prettyName(dest.name)}`
    navigator.vibrate?.(stage === 'here' ? [250, 120, 250] : [180])
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
      try {
        new Notification(title, { body, tag: 'adanabus-ride' })
      } catch {
        // some mobile browsers only allow notifications from a service worker
      }
    }
  }, [arrived, stopsLeft, eta, dest])

  const userGap = geo.position && bus ? distance(geo.position, bus) : null

  return (
    <div className="pb-8">
      <DetailHeader onBack={() => back({ name: 'line', code, dir, vehicle: vehicleId })}>
        <div className="flex items-center gap-3">
          <RouteBadge code={code} size="lg" />
          <div className="min-w-0">
            <p className="truncate text-[16px] leading-tight font-bold">Yolculuk</p>
            <p className="truncate text-[12.5px] text-[var(--muted)] tabular">{bus ? `${bus.plate || `Araç ${bus.id}`} · ${prettyName(line?.headSign ?? '')}` : 'Otobüs aranıyor…'}</p>
          </div>
        </div>
      </DetailHeader>

      {error && !line && <ErrorNote message={error} onRetry={refresh} />}
      {!line && !error && <SkeletonRows count={4} />}
      {line && !bus && (
        <Empty icon={SignalNo01Icon} title="Bu otobüs şu an görünmüyor">
          Canlı yayından düşmüş ya da seferi bitmiş olabilir. Hattın ekranından başka bir otobüs seçebilirsin.
        </Empty>
      )}

      {line && bus && (
        <>
          <div className="flex flex-col gap-2 px-4 pt-1">
            {bus.phase === 'leaving' && (
              <Notice tone="danger" icon={Alert02Icon} title="Otobüs güzergâhtan ayrıldı">
                {bus.note ?? 'Bu sefere devam etmeyebilir.'} Varış süresi hesaplanamıyor.
              </Notice>
            )}
            {bus.phase === 'lost' && (
              <Notice tone="warn" icon={SignalNo01Icon} title="Otobüsün sinyali kesildi">
                Son bilinen konum gösteriliyor; varış süresi güncellenemiyor.
              </Notice>
            )}
            {(bus.phase === 'stuck' || bus.phase === 'jam') && (
              <Notice tone="warn" icon={TrafficLightIcon} title={PHASE_LABEL[bus.phase]}>
                {bus.note ?? ''} · süre buna göre uzayabilir.
              </Notice>
            )}
            {userGap !== null && userGap > 400 && (geo.position?.accuracy ?? 999) < 150 && (
              <Notice icon={Location01Icon} title={`Konumun otobüsten ${formatDistance(userGap)} uzakta`}>
                Doğru otobüsü seçtiğinden emin ol; plakayı otobüsün içinde, ön camda görebilirsin.
              </Notice>
            )}
          </div>

          {!dest ? (
            <>
              <SectionTitle>İneceğin durağı seç</SectionTitle>
              <ul className="flex flex-col px-2">
                {ahead.map(({ s, i }) => {
                  const e = etaTo(bus, i, elapsed)
                  return (
                    <li key={`${s.id}-${i}`}>
                      <button
                        type="button"
                        onClick={() => navigate({ name: 'ride', code, dir, vehicle: vehicleId, stop: s.id }, { replace: true })}
                        className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-[var(--hairline)]"
                      >
                        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-[var(--hairline)] text-[var(--muted)]">
                          <Icon icon={Flag01Icon} size={16} />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium">{prettyName(s.name)}</span>
                        {e !== null && <span className="shrink-0 text-[13px] font-semibold text-[var(--muted)] tabular">{e < 45 ? 'şimdi' : `~${formatEta(e)}`}</span>}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </>
          ) : (
            <>
              <div className="mx-4 mt-3 rounded-[24px] border border-[var(--hairline)] bg-[var(--surface-strong)] p-4" style={{ '--c': color } as React.CSSProperties}>
                <p className="flex items-center gap-2 text-[12.5px] font-semibold text-[var(--muted)]">
                  <Icon icon={Flag01Icon} size={15} /> {prettyName(dest.name)}
                </p>
                {arrived ? (
                  <p className="mt-1 text-[30px] leading-tight font-bold text-emerald-600 dark:text-emerald-400">Durağına geldin</p>
                ) : (
                  <>
                    <p className="mt-1 flex items-baseline gap-2">
                      <span className="text-[38px] leading-none font-bold tracking-tight tabular">{eta === null ? '—' : eta < 45 ? 'Şimdi' : formatEta(eta)}</span>
                      {eta !== null && eta >= 45 && <span className="text-[15px] font-semibold text-[var(--muted)] tabular">varış {clock(now + eta * 1000)}</span>}
                    </p>
                    {eta !== null && sigma !== null && eta >= 120 && (
                      <p className="mt-1 text-[12.5px] text-[var(--muted)] tabular">
                        Büyük olasılıkla {clock(now + Math.max(0, eta - sigma) * 1000)} – {clock(now + (eta + sigma) * 1000)} arası
                      </p>
                    )}
                  </>
                )}
                <RideProgress line={line} start={startAlong.current} at={bus.along} end={dest.along} color={color} />
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <Cell label="Kalan durak" value={arrived ? '0' : String(stopsLeft)} />
                  <Cell label="Kalan yol" value={bus.along !== null ? formatDistance(Math.max(0, dest.along - bus.along)) : '—'} />
                  <Cell label="Hız" value={formatSpeed(bus.speedKmh)} />
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <PhaseBadge phase={bus.phase} since={bus.phaseSince} now={now} />
                  {bus.note && <span className="truncate text-[12px] text-[var(--muted)]">{bus.note}</span>}
                </div>
              </div>

              {!arrived && stopsLeft === 1 && (
                <div className="px-4 pt-3">
                  <Notice tone="warn" icon={Notification03Icon} title="İnmeye hazırlan">
                    Sıradaki durak {prettyName(dest.name)}. Düğmeye basmayı unutma.
                  </Notice>
                </div>
              )}

              <RideControls follow={follow} setFollow={setFollow} onChangeStop={() => navigate({ name: 'ride', code, dir, vehicle: vehicleId }, { replace: true })} />

              <SectionTitle trailing={`${stopsLeft} durak`}>Yol boyunca</SectionTitle>
              <ol className="flex flex-col px-4">
                {between.map(({ s, i }) => {
                  const e = etaTo(bus, i, elapsed)
                  const isDest = i === destIdx
                  return (
                    <li key={`${s.id}-${i}`} className="flex items-center gap-3 py-1.5">
                      <span className="relative flex w-6 shrink-0 justify-center self-stretch" aria-hidden>
                        <span className="absolute inset-y-[-6px] w-1" style={{ background: color }} />
                        <span className="relative z-10 my-auto rounded-full border-[3px] bg-[var(--surface-strong)]" style={{ borderColor: color, width: isDest ? 16 : 11, height: isDest ? 16 : 11 }} />
                      </span>
                      <span className={`min-w-0 flex-1 truncate text-[14px] ${isDest ? 'font-bold' : 'font-medium'}`}>{prettyName(s.name)}</span>
                      {e !== null && <span className="shrink-0 text-[12.5px] font-semibold text-[var(--muted)] tabular">{clock(now + e * 1000)}</span>}
                    </li>
                  )
                })}
              </ol>
              <p className="px-4 pt-2 text-[11.5px] leading-relaxed text-[var(--muted)]">
                Süreler; bu hattın otobüslerinin durak aralarında ölçülen sürelerinden, şu anki trafikten ve otobüsün kendi hızından hesaplanır, 10 saniyede bir güncellenir.
              </p>
            </>
          )}
        </>
      )}
    </div>
  )
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-[var(--hairline)] py-2">
      <p className="text-[11px] text-[var(--muted)]">{label}</p>
      <p className="text-[15px] font-bold tabular">{value}</p>
    </div>
  )
}

function RideProgress({ line, start, at, end, color }: { line: LineDetail; start: number | null; at: number | null; end: number; color: string }) {
  const from = Math.min(start ?? at ?? 0, end)
  const p = at === null || end <= from ? 0 : Math.min(1, Math.max(0, (at - from) / (end - from)))
  return (
    <div className="mt-3" aria-label={`Yolun yüzde ${Math.round(p * 100)} kadarı geride`}>
      <div className="relative h-2 rounded-full bg-[var(--hairline)]">
        <div className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-700" style={{ width: `${p * 100}%`, background: color }} />
        <span className="absolute top-1/2 grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full text-white shadow ring-2 ring-white dark:ring-neutral-900" style={{ left: `${p * 100}%`, background: color }}>
          <Icon icon={Navigation03Icon} size={11} strokeWidth={2.2} />
        </span>
      </div>
      <span className="sr-only">{line.route}</span>
    </div>
  )
}

/** Follow on the map, a notification permission, and keeping the screen on. */
function RideControls({ follow, setFollow, onChangeStop }: { follow: boolean; setFollow: (v: boolean) => void; onChangeStop: () => void }) {
  const [perm, setPerm] = useState<NotificationPermission | 'unsupported'>(() => ('Notification' in window ? Notification.permission : 'unsupported'))
  const [awake, setAwake] = useState(false)
  const lock = useRef<WakeLockSentinel | null>(null)

  useEffect(() => {
    if (!awake || !('wakeLock' in navigator)) return
    let cancelled = false
    const take = async () => {
      try {
        const l = await navigator.wakeLock.request('screen')
        if (cancelled) void l.release()
        else lock.current = l
      } catch {
        setAwake(false)
      }
    }
    void take()
    const again = () => document.visibilityState === 'visible' && void take()
    document.addEventListener('visibilitychange', again)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', again)
      void lock.current?.release()
      lock.current = null
    }
  }, [awake])

  return (
    <div className="flex flex-wrap gap-2 px-4 pt-3">
      <GlassButton size="sm" material={follow ? 'tinted' : 'clear'} className={follow ? 'bg-[var(--accent)] text-white' : ''} aria-pressed={follow} onClick={() => setFollow(!follow)}>
        {follow ? 'Haritada takip ediliyor' : 'Haritada takip et'}
      </GlassButton>
      {perm === 'default' && (
        <GlassButton size="sm" onClick={() => void Notification.requestPermission().then(setPerm)}>
          Bildirim izni ver
        </GlassButton>
      )}
      {'wakeLock' in navigator && (
        <GlassButton size="sm" aria-pressed={awake} material={awake ? 'tinted' : 'clear'} className={awake ? 'bg-emerald-500 text-white' : ''} onClick={() => setAwake(!awake)}>
          {awake ? 'Ekran açık kalıyor' : 'Ekranı açık tut'}
        </GlassButton>
      )}
      <GlassButton size="sm" onClick={onChangeStop}>
        Durağı değiştir
      </GlassButton>
    </div>
  )
}
