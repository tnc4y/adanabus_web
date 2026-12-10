import { Bus01Icon } from '@hugeicons/core-free-icons'
import { useMemo, useState } from 'react'

import { GlassTabs } from '@/components/liquid-glass'
import { Empty, ErrorNote, LiveDot, Row, RouteBadge, SectionTitle, SkeletonRows } from '@/components/ui'
import { useApp, useScene } from '@/app/context'
import { prettyName } from '@/lib/format'
import { navigate } from '@/lib/router'

export function LinesView() {
  const { routes, city } = useApp()
  const [filter, setFilter] = useState<'all' | 'live'>('all')

  useScene({ line: null, stops: [], catalog: true, selectedStop: null, vehicles: 'city', selectedVehicle: null }, [])

  const live = useMemo(() => {
    const byRoute = new Map<string, { count: number; dirs: Set<string> }>()
    for (const v of city.data?.vehicles ?? []) {
      const e = byRoute.get(v.route) ?? { count: 0, dirs: new Set<string>() }
      e.count++
      e.dirs.add(v.dir)
      byRoute.set(v.route, e)
    }
    return byRoute
  }, [city.data])

  const list = useMemo(() => {
    const all = routes.data ?? []
    return filter === 'live' ? all.filter((r) => live.has(r.code)) : all
  }, [routes.data, filter, live])

  return (
    <div className="pb-6">
      <div className="flex items-center justify-between gap-3 px-4 pt-1">
        <GlassTabs
          aria-label="Hat filtresi"
          size="sm"
          value={filter}
          onValueChange={setFilter}
          options={[
            { value: 'all', label: `Tümü${routes.data ? ` (${routes.data.length})` : ''}` },
            { value: 'live', label: `Yolda olanlar (${live.size})` },
          ]}
        />
      </div>
      <SectionTitle>Hatlar</SectionTitle>
      {routes.error && !routes.data && <ErrorNote message={routes.error} onRetry={routes.refresh} />}
      {!routes.data && !routes.error && <SkeletonRows count={6} />}
      {routes.data && list.length === 0 && (
        <Empty icon={Bus01Icon} title={city.data?.warming ? 'Canlı veri hazırlanıyor' : 'Şu an yolda otobüs yok'}>
          {city.data?.warming ? 'Bütün hatlar ilk kez taranıyor, birkaç saniye sürer.' : 'Gece saatlerinde seferler azalır.'}
        </Empty>
      )}
      <ul className="flex flex-col px-2">
        {list.map((r) => {
          const l = live.get(r.code)
          // Open the direction that has a bus on the road, if only one has.
          const dir = l && l.dirs.size === 1 && l.dirs.has('1') ? '1' : (r.directions[0]?.dir ?? '0')
          return (
            <li key={r.code}>
              <Row onClick={() => navigate({ name: 'line', code: r.code, dir })}>
                <RouteBadge code={r.code} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14.5px] font-semibold">{prettyName(r.name)}</p>
                  <p className="truncate text-[12px] text-[var(--muted)]">
                    {r.directions.length > 1 ? 'Gidiş – dönüş' : 'Tek yön / ring'}
                  </p>
                </div>
                {l ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/12 px-2.5 py-1 text-[12px] font-semibold text-emerald-700 tabular dark:text-emerald-300">
                    <LiveDot /> {l.count}
                  </span>
                ) : null}
              </Row>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
