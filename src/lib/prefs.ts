// Small persisted switches (traffic layer on/off), shared by every component that reads them.

import { useSyncExternalStore } from 'react'

const TRAFFIC_KEY = 'adanabus:traffic'
const listeners = new Set<() => void>()
let traffic = (() => {
  try {
    return localStorage.getItem(TRAFFIC_KEY) !== '0'
  } catch {
    return true
  }
})()

export function setTraffic(on: boolean) {
  traffic = on
  try {
    localStorage.setItem(TRAFFIC_KEY, on ? '1' : '0')
  } catch {
    // private mode: keep it for this visit
  }
  listeners.forEach((l) => l())
}

export function useTrafficPref(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => traffic,
  )
}
