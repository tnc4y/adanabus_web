import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'

import { sweepFrom, sweepPage } from '@/components/liquid-glass/glass-sweep'

export type Theme = 'light' | 'dark'

const KEY = 'adanabus:theme'
const listeners = new Set<() => void>()
const media = window.matchMedia('(prefers-color-scheme: dark)')

function initial(): Theme {
  const saved = localStorage.getItem(KEY)
  if (saved === 'light' || saved === 'dark') return saved
  return media.matches ? 'dark' : 'light'
}

let theme: Theme = initial()
apply(theme)

function apply(next: Theme) {
  const root = document.documentElement
  root.classList.toggle('dark', next === 'dark')
  root.style.colorScheme = next
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'dark' ? '#0b0d12' : '#f4f6fa')
}

function set(next: Theme, remember = true) {
  theme = next
  if (remember) localStorage.setItem(KEY, next)
  apply(next)
  listeners.forEach((l) => l())
}

media.addEventListener('change', (e) => {
  if (!localStorage.getItem(KEY)) set(e.matches ? 'dark' : 'light', false)
})

export function useTheme(): Theme {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => theme,
  )
}

// The wave's four colours, from its back to its front (deep, vivid, light, pale).
const TO_DARK = ['#0b1d4d', '#2a4bd7', '#6a8dff', '#c9d6ff']
const TO_LIGHT = ['#ff9f0a', '#ffc53d', '#ffe08a', '#fff6d6']

/**
 * Turns the page to the other theme behind a wave of colour (Liquid Glass `sweepPage`),
 * coming from the button that was pressed. Where the wave cannot play (reduced motion,
 * no WebGL or no view transitions) the theme simply changes.
 */
export function toggleTheme(button?: Element | null) {
  const next: Theme = theme === 'dark' ? 'light' : 'dark'
  const change = () => flushSync(() => set(next))
  if (!button) return change()
  const work = new Promise((done) => setTimeout(done, 150))
  if (!sweepPage({ ...sweepFrom(button, 'center'), colors: next === 'dark' ? TO_DARK : TO_LIGHT, work, change })) {
    void work.then(change)
  }
}
