import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

export type Snap = 'peek' | 'half' | 'full'

/**
 * The phone layout's bottom sheet: the map stays on screen, the sheet slides up over it.
 * Drag the handle (or the header) between three heights; it settles on the nearest one,
 * or follows a flick.
 */
export function Sheet({
  snap,
  onSnap,
  onVisibleHeight,
  header,
  children,
}: {
  snap: Snap
  onSnap: (snap: Snap) => void
  onVisibleHeight: (px: number) => void
  header: ReactNode
  children: ReactNode
}) {
  const [vh, setVh] = useState(() => window.innerHeight)
  const [drag, setDrag] = useState<number | null>(null)
  const start = useRef<{ y: number; h: number; t: number; pointer: number; active: boolean } | null>(null)

  useEffect(() => {
    const onResize = () => setVh(window.innerHeight)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const heights = useMemo(() => ({ peek: 176, half: Math.round(vh * 0.5), full: vh - 56 }), [vh])
  const height = drag ?? heights[snap]

  useEffect(() => {
    onVisibleHeight(Math.min(height, heights.half))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height, vh])

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('input, textarea, select, [role="radio"], [role="tab"], button:not([data-sheet-handle])')) return
      start.current = { y: e.clientY, h: heights[snap], t: performance.now(), pointer: e.pointerId, active: false }
    },
    [heights, snap],
  )

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const s = start.current
      if (!s || s.pointer !== e.pointerId) return
      const dy = s.y - e.clientY
      if (!s.active) {
        if (Math.abs(dy) < 6) return
        s.active = true
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      }
      setDrag(Math.max(110, Math.min(heights.full, s.h + dy)))
    },
    [heights.full],
  )

  const onPointerUp = useCallback(
    (e: React.PointerEvent) => {
      const s = start.current
      start.current = null
      if (!s || !s.active || drag === null) {
        setDrag(null)
        return
      }
      const velocity = (s.y - e.clientY) / Math.max(1, performance.now() - s.t) // px/ms, up is +
      const order: Snap[] = ['peek', 'half', 'full']
      let next: Snap
      if (Math.abs(velocity) > 0.5) {
        const i = order.indexOf(snap)
        next = order[Math.max(0, Math.min(2, i + (velocity > 0 ? 1 : -1)))]
      } else {
        next = order.reduce((best, k) => (Math.abs(heights[k] - drag) < Math.abs(heights[best] - drag) ? k : best), 'peek' as Snap)
      }
      setDrag(null)
      onSnap(next)
    },
    [drag, heights, onSnap, snap],
  )

  const toggle = () => onSnap(snap === 'peek' ? 'half' : snap === 'half' ? 'full' : 'half')

  return (
    <section
      aria-label="Bilgi paneli"
      className="panel fixed inset-x-0 bottom-0 z-20 flex flex-col rounded-t-[28px] border-b-0 shadow-[var(--sheet-shadow)]"
      style={{
        height,
        transition: drag === null ? 'height 420ms cubic-bezier(0.32, 0.72, 0, 1)' : 'none',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <div className="touch-none select-none" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <button
          type="button"
          data-sheet-handle
          onClick={toggle}
          aria-label={snap === 'full' ? 'Paneli küçült' : 'Paneli büyüt'}
          className="mx-auto flex h-6 w-full items-center justify-center"
        >
          <span className="h-[5px] w-10 rounded-full bg-[var(--muted)] opacity-40" />
        </button>
        {header}
      </div>
      <div className="scroll-area min-h-0 flex-1">{children}</div>
    </section>
  )
}
