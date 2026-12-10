import { Bus01Icon, Location04Icon } from '@hugeicons/core-free-icons'
import { useMemo } from 'react'

import { GlassBadge, GlassTabs } from '@/components/liquid-glass'
import { GlassSearch, type GlassSearchItem, type GlassSearchLayer } from '@/components/liquid-glass/glass-search'
import { Icon } from '@/components/ui'
import { useApp } from '@/app/context'
import { prettyName } from '@/lib/format'
import { navigate, type Route } from '@/lib/router'

export type RootTab = 'nearby' | 'lines' | 'plan' | 'favorites'

/** The top of the panel on the three main screens: name, search over lines and stops, tabs. */
export function Header({ tab, compact = false }: { tab: RootTab; compact?: boolean }) {
  const { routes, catalog, city } = useApp()

  const layers = useMemo<GlassSearchLayer[]>(() => {
    const lineItems: GlassSearchItem[] = (routes.data ?? []).map((r) => ({
      value: r.code,
      label: `${r.code}  ${prettyName(r.name)}`,
      description: r.directions.map((d) => prettyName(d.name)).join('  ·  '),
      keywords: [r.code, ...r.directions.map((d) => d.name)],
    }))
    const stopItems: GlassSearchItem[] = (catalog.data ?? []).map((s) => ({
      value: s.id,
      label: prettyName(s.name),
      description: s.routes.length ? `Hatlar: ${s.routes.slice(0, 8).join(', ')}${s.routes.length > 8 ? '…' : ''}` : `Durak ${s.id}`,
      keywords: [s.id],
    }))
    return [
      { value: 'lines', label: 'Hatlar', icon: <Icon icon={Bus01Icon} />, items: lineItems },
      { value: 'stops', label: 'Duraklar', icon: <Icon icon={Location04Icon} />, items: stopItems },
    ]
  }, [routes.data, catalog.data])

  const liveCount = useMemo(() => new Set(city.data?.vehicles.map((v) => v.id)).size, [city.data])

  const go = (route: Route) => navigate(route)

  return (
    <div className="flex flex-col gap-3 px-4 pt-2 pb-3">
      {!compact && (
        <div className="flex h-10 items-center gap-3">
          <div className="grid size-9 place-items-center rounded-[12px] bg-[var(--accent)] text-white shadow-[0_6px_16px_-6px_var(--accent)]">
            <Icon icon={Bus01Icon} size={20} strokeWidth={2} />
          </div>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="text-[17px] font-bold tracking-tight">AdanaBus</p>
            <p className="text-[12px] text-[var(--muted)] tabular">
              {city.data?.warming ? 'Canlı veri hazırlanıyor…' : liveCount ? `${liveCount} otobüs şu an yolda` : 'Canlı otobüs takibi'}
            </p>
          </div>
          <div className="relative">
            <GlassBadge className="bg-emerald-500 text-white">Canlı</GlassBadge>
          </div>
        </div>
      )}
      {tab !== 'plan' && <GlassSearch
        label="Hat veya durak ara"
        placeholder="Hat numarası, hat adı ya da durak ara"
        className="w-full"
        empty="Sonuç bulunamadı"
        limit={40}
        layers={layers}
        onAction={(item, layer) => {
          if (layer.value === 'lines') go({ name: 'line', code: item.value, dir: '0' })
          else go({ name: 'stop', id: item.value })
        }}
      />}
      <GlassTabs
        aria-label="Bölüm"
        size="md"
        className="flex w-full [&>[role=radio]]:flex-1"
        value={tab}
        onValueChange={(v) => go({ name: v as RootTab })}
        options={[
          { value: 'nearby', label: 'Yakınımda' },
          { value: 'lines', label: 'Hatlar' },
          { value: 'plan', label: 'Rota' },
          { value: 'favorites', label: 'Favoriler' },
        ]}
      />
    </div>
  )
}
