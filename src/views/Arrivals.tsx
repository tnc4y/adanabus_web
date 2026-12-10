import { Alert02Icon, BicycleIcon, SnowIcon, TrafficLightIcon, WheelchairIcon } from '@hugeicons/core-free-icons'

import { Icon, RouteBadge } from '@/components/ui'
import { api } from '@/lib/api'
import { formatMinutes, prettyName } from '@/lib/format'
import { usePolling } from '@/lib/hooks'
import type { Arrival } from '@/lib/types'

/** A one-line warning under an arrival when the bus is not behaving like a bus on its way. */
function arrivalWarning(a: Arrival, now: number): { tone: 'danger' | 'warn'; text: string } | null {
  const minutes = a.phaseSince ? Math.round((now - a.phaseSince) / 60_000) : 0
  switch (a.phase) {
    case 'leaving':
      return { tone: 'danger', text: `${a.note ?? 'Güzergâhtan ayrıldı'} · gelmeyebilir` }
    case 'lost':
      return { tone: 'warn', text: 'Canlı yayından düştü, süre güvenilir değil' }
    case 'offRoute':
      return { tone: 'warn', text: a.note ?? 'Güzergâh dışında' }
    case 'stuck':
      return minutes >= 2 ? { tone: 'warn', text: `${a.note ?? 'Duruyor'} · ${minutes} dk` } : null
    case 'jam':
      return { tone: 'warn', text: 'Yoğun trafikte, gecikebilir' }
    case 'terminal':
      return { tone: 'warn', text: 'Henüz ilk duraktan kalkmadı' }
    default:
      return null
  }
}

export function Amenities({ accessible, ac, bike }: { accessible: boolean; ac: boolean; bike: boolean }) {
  if (!accessible && !ac && !bike) return null
  return (
    <span className="inline-flex items-center gap-1 text-[var(--muted)]">
      {accessible && (
        <span title="Engelli erişimine uygun" aria-label="Engelli erişimine uygun">
          <Icon icon={WheelchairIcon} size={14} />
        </span>
      )}
      {ac && (
        <span title="Klimalı" aria-label="Klimalı">
          <Icon icon={SnowIcon} size={14} />
        </span>
      )}
      {bike && (
        <span title="Bisiklet taşıyabilir" aria-label="Bisiklet taşıyabilir">
          <Icon icon={BicycleIcon} size={14} />
        </span>
      )}
    </span>
  )
}

/** The big minutes on the trailing edge: "3 dk", or "Geliyor" in green when it is about to arrive. */
export function Minutes({ minutes, stopsAway }: { minutes: number | null; stopsAway: number | null }) {
  const soon = minutes !== null && minutes <= 1
  return (
    <div className="flex shrink-0 flex-col items-end leading-tight">
      <span className={`text-[17px] font-bold tabular ${soon ? 'text-emerald-600 dark:text-emerald-400' : ''}`}>{formatMinutes(minutes)}</span>
      {stopsAway !== null && <span className="text-[11.5px] text-[var(--muted)] tabular">{stopsAway === 0 ? 'durakta' : `${stopsAway} durak önce`}</span>}
    </div>
  )
}

export function ArrivalRow({ a, onClick }: { a: Arrival; onClick?: () => void }) {
  const warning = arrivalWarning(a, Date.now())
  const unreliable = a.phase === 'leaving'
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-[var(--hairline)] focus-visible:bg-[var(--hairline)] focus-visible:outline-none"
    >
      <RouteBadge code={a.route} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14.5px] font-semibold">{prettyName(a.headSign) || `${a.route} numaralı hat`}</p>
        <p className="flex items-center gap-2 text-[12px] text-[var(--muted)] tabular">
          {a.plate && <span>{a.plate}</span>}
          {a.speedKmh !== null && <span>{a.speedKmh} km/sa</span>}
          <Amenities accessible={a.accessible} ac={a.ac} bike={a.bike} />
        </p>
        {warning && (
          <p
            className={`mt-0.5 flex items-center gap-1 text-[12px] font-medium ${warning.tone === 'danger' ? 'text-red-600 dark:text-red-400' : 'text-amber-700 dark:text-amber-300'}`}
          >
            <Icon icon={warning.tone === 'danger' ? Alert02Icon : TrafficLightIcon} size={13} />
            <span className="truncate">{warning.text}</span>
          </p>
        )}
      </div>
      <div className={unreliable ? 'line-through opacity-50' : ''}>
        <Minutes minutes={a.minutes} stopsAway={a.stopsAway} />
      </div>
    </button>
  )
}

/** A short live list of what is coming to a stop, for stop cards on the main screens. */
export function ArrivalsPreview({ stopId, max = 3, onPick }: { stopId: string; max?: number; onPick: (a: Arrival) => void }) {
  const { data, error } = usePolling(`stop:${stopId}`, (signal) => api.stop(stopId, signal), 20_000, true)
  if (error && !data) return <p className="px-3 pb-2 text-[12.5px] text-[var(--muted)]">Varış bilgisi alınamadı.</p>
  if (!data) {
    return (
      <div className="flex gap-2 px-3 pb-3" aria-hidden>
        <div className="skeleton h-7 w-24 rounded-lg" />
        <div className="skeleton h-7 w-24 rounded-lg" />
      </div>
    )
  }
  if (data.arrivals.length === 0) return <p className="px-3 pb-3 text-[12.5px] text-[var(--muted)]">Şu an yaklaşan otobüs görünmüyor.</p>
  return (
    <div className="flex flex-wrap gap-2 px-3 pb-3">
      {data.arrivals.slice(0, max).map((a) => (
        <button
          key={`${a.vehicleId}-${a.route}`}
          type="button"
          onClick={() => onPick(a)}
          className="inline-flex items-center gap-2 rounded-xl bg-[var(--hairline)] py-1 pr-2.5 pl-1 text-[13px] font-semibold tabular transition-colors hover:bg-[color-mix(in_srgb,var(--hairline)_60%,var(--accent)_14%)]"
        >
          <RouteBadge code={a.route} size="sm" />
          <span className={a.minutes !== null && a.minutes <= 1 ? 'text-emerald-600 dark:text-emerald-400' : ''}>{formatMinutes(a.minutes)}</span>
        </button>
      ))}
    </div>
  )
}
