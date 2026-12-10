import { StarIcon } from '@hugeicons/core-free-icons'

import { Empty, Row, RouteBadge, SectionTitle } from '@/components/ui'
import { useScene } from '@/app/context'
import { prettyName } from '@/lib/format'
import { useFavorites } from '@/lib/favorites'
import { navigate } from '@/lib/router'

import { ArrivalsPreview } from './Arrivals'

export function FavoritesView() {
  const fav = useFavorites()

  useScene(
    {
      line: null,
      stops: fav.stops.map((s) => ({ id: s.id, name: prettyName(s.name), lat: s.lat, lng: s.lng, color: '#f5a524' })),
      catalog: true,
      selectedStop: null,
      vehicles: 'city',
      selectedVehicle: null,
    },
    [fav.stops],
  )

  if (fav.stops.length === 0 && fav.lines.length === 0) {
    return (
      <Empty icon={StarIcon} title="Henüz favorin yok">
        Bir durağın ya da hattın sayfasındaki yıldıza dokun; burada canlı varışlarıyla birlikte görünür.
      </Empty>
    )
  }

  return (
    <div className="pb-6">
      {fav.stops.length > 0 && (
        <>
          <SectionTitle>Favori duraklar</SectionTitle>
          <ul className="flex flex-col gap-1 px-2">
            {fav.stops.map((s) => (
              <li key={s.id}>
                <Row onClick={() => navigate({ name: 'stop', id: s.id })} className="pb-1">
                  <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-amber-400/20 text-amber-600 dark:text-amber-300">★</div>
                  <p className="min-w-0 flex-1 truncate text-[15px] font-semibold">{prettyName(s.name)}</p>
                </Row>
                <div className="pl-12">
                  <ArrivalsPreview
                    stopId={s.id}
                    max={4}
                    onPick={(a) => navigate(a.dir ? { name: 'line', code: a.route, dir: a.dir, vehicle: a.vehicleId, stop: s.id } : { name: 'stop', id: s.id })}
                  />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {fav.lines.length > 0 && (
        <>
          <SectionTitle>Favori hatlar</SectionTitle>
          <ul className="flex flex-col px-2">
            {fav.lines.map((l) => (
              <li key={`${l.code}-${l.dir}`}>
                <Row onClick={() => navigate({ name: 'line', code: l.code, dir: l.dir === '1' ? '1' : '0' })}>
                  <RouteBadge code={l.code} />
                  <p className="min-w-0 flex-1 truncate text-[14.5px] font-semibold">{prettyName(l.name)}</p>
                </Row>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
