import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react'
import { ArrowLeft01Icon, StarIcon } from '@hugeicons/core-free-icons'
import type { ReactNode } from 'react'

import { GlassButton } from '@/components/liquid-glass'
import { routeColor } from '@/lib/colors'
import { PHASE_SHORT, PHASE_TONE } from '@/lib/format'
import type { Phase } from '@/lib/types'

export function Icon({ icon, className, size = 18, strokeWidth = 1.8 }: { icon: IconSvgElement; className?: string; size?: number; strokeWidth?: number }) {
  return <HugeiconsIcon icon={icon} size={size} strokeWidth={strokeWidth} className={className} aria-hidden />
}

export function RouteBadge({ code, size = 'md', className = '' }: { code: string; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const sizes = {
    sm: 'h-6 min-w-9 px-1.5 text-[12px] rounded-lg',
    md: 'h-8 min-w-12 px-2 text-[14px] rounded-[10px]',
    lg: 'h-11 min-w-16 px-3 text-[19px] rounded-[14px]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center font-bold tracking-tight text-white tabular shadow-[inset_0_-2px_0_rgb(0_0_0/0.12)] ${sizes[size]} ${className}`}
      style={{ background: routeColor(code) }}
    >
      {code}
    </span>
  )
}

/** The bar on top of a detail screen: back, title, and actions on the trailing edge. */
export function DetailHeader({ onBack, children, actions }: { onBack: () => void; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 px-4 pt-3 pb-2">
      <GlassButton aria-label="Geri" className="w-10 shrink-0 !px-0" onClick={onBack} icon={<Icon icon={ArrowLeft01Icon} />} />
      <div className="min-w-0 flex-1">{children}</div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  )
}

export function FavoriteButton({ active, onToggle, label }: { active: boolean; onToggle: () => void; label: string }) {
  return (
    <GlassButton
      aria-label={active ? `${label} favorilerden çıkar` : `${label} favorilere ekle`}
      aria-pressed={active}
      material={active ? 'tinted' : 'clear'}
      className={`w-10 !px-0 ${active ? 'bg-amber-400 text-amber-950' : ''}`}
      onClick={onToggle}
      icon={<HugeiconsIcon icon={StarIcon} size={18} strokeWidth={1.8} fill={active ? 'currentColor' : 'none'} aria-hidden />}
    />
  )
}

export function SectionTitle({ children, trailing }: { children: ReactNode; trailing?: ReactNode }) {
  return (
    <div className="flex items-center justify-between px-4 pt-5 pb-2">
      <h3 className="text-[13px] font-semibold tracking-wide text-[var(--muted)] uppercase">{children}</h3>
      {trailing && <div className="text-[12px] text-[var(--muted)]">{trailing}</div>}
    </div>
  )
}

export function Empty({ icon, title, children }: { icon: IconSvgElement; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
      <div className="grid size-12 place-items-center rounded-2xl bg-[var(--hairline)] text-[var(--muted)]">
        <Icon icon={icon} size={22} />
      </div>
      <p className="text-[15px] font-semibold">{title}</p>
      {children && <div className="max-w-xs text-[13.5px] leading-relaxed text-[var(--muted)]">{children}</div>}
    </div>
  )
}

export function SkeletonRows({ count = 4 }: { count?: number }) {
  return (
    <div className="flex flex-col gap-2 px-4 py-2" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="skeleton h-16 rounded-2xl" />
      ))}
    </div>
  )
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="mx-4 my-3 flex items-center gap-3 rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-[13.5px] text-red-700 dark:text-red-300">
      <span className="flex-1">{message}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="font-semibold underline underline-offset-2">
          Tekrar dene
        </button>
      )}
    </div>
  )
}

/** A row in a list: a real button, full width, with a hairline under it. */
export function Row({ onClick, children, className = '', active = false }: { onClick?: () => void; children: ReactNode; className?: string; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors hover:bg-[var(--hairline)] focus-visible:bg-[var(--hairline)] focus-visible:outline-none ${active ? 'bg-[var(--hairline)]' : ''} ${className}`}
    >
      {children}
    </button>
  )
}

export function LiveDot({ className = '' }: { className?: string }) {
  return (
    <span className={`relative inline-flex size-2 ${className}`} aria-hidden>
      <span className="absolute inset-0 animate-ping rounded-full bg-emerald-500/60" />
      <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
    </span>
  )
}

/** A small coloured pill with what a bus is doing. */
export function PhaseBadge({ phase, since, now }: { phase: Phase; since?: number | null; now?: number }) {
  const minutes = since && now && (phase === 'stuck' || phase === 'terminal' || phase === 'jam' || phase === 'lost') ? Math.round((now - since) / 60_000) : null
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${PHASE_TONE[phase]}`}>
      {PHASE_SHORT[phase]}
      {minutes !== null && minutes >= 1 && ` · ${minutes} dk`}
    </span>
  )
}

/** A highlighted note across the panel: warnings about buses, hints. */
export function Notice({ tone = 'info', icon, title, children, action }: { tone?: 'info' | 'warn' | 'danger'; icon: IconSvgElement; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  const tones = {
    info: 'border-sky-500/20 bg-sky-500/10 text-sky-900 dark:text-sky-100',
    warn: 'border-amber-500/25 bg-amber-500/12 text-amber-900 dark:text-amber-100',
    danger: 'border-red-500/25 bg-red-500/10 text-red-900 dark:text-red-100',
  }
  const iconTone = { info: 'text-sky-600 dark:text-sky-300', warn: 'text-amber-600 dark:text-amber-300', danger: 'text-red-600 dark:text-red-300' }
  return (
    <div className={`flex items-start gap-3 rounded-2xl border px-3.5 py-3 ${tones[tone]}`}>
      <span className={`mt-0.5 shrink-0 ${iconTone[tone]}`}>
        <Icon icon={icon} size={18} />
      </span>
      <div className="min-w-0 flex-1 text-[13px] leading-snug">
        <p className="font-semibold">{title}</p>
        {children && <div className="mt-0.5 opacity-85">{children}</div>}
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  )
}
