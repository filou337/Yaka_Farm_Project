import { useCallback, useSyncExternalStore } from 'react'

export type Theme = 'jour' | 'nuit'

const KEY = 'yaka-theme'
const META: Record<Theme, string> = { jour: '#EEE6D8', nuit: '#1C271F' }
const listeners = new Set<() => void>()

function current(): Theme {
  return document.documentElement.dataset.theme === 'nuit' ? 'nuit' : 'jour'
}

export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', META[theme])
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    /* stockage indisponible : le choix vaut pour la session */
  }
  listeners.forEach((l) => l())
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(subscribe, current)
  const toggle = useCallback(() => setTheme(current() === 'nuit' ? 'jour' : 'nuit'), [])
  return [theme, toggle]
}
