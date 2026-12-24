import { useState, useSyncExternalStore } from 'react'

const THEMES = ['auto', 'light', 'dark'] as const
type Theme = (typeof THEMES)[number]
const KEY = 'rv-lab-theme'
const system = matchMedia('(prefers-color-scheme: dark)')

function apply(theme: Theme): Theme {
  if (theme === 'auto') delete document.documentElement.dataset['theme']
  else document.documentElement.dataset['theme'] = theme
  return theme
}

function saved(): Theme {
  try {
    return THEMES.find((t) => t === localStorage.getItem(KEY)) ?? 'auto'
  } catch {
    return 'auto' // storage can be blocked
  }
}

const initial = apply(saved())

/** `palette` changes whenever the colors on screen do, so canvases know when to draw again. */
export function useTheme() {
  const [theme, setTheme] = useState(initial)
  const systemDark = useSyncExternalStore(
    (changed) => {
      system.addEventListener('change', changed)
      return () => { system.removeEventListener('change', changed) }
    },
    () => system.matches,
  )
  const next = () => {
    const chosen = apply(THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length] as Theme)
    setTheme(chosen)
    try {
      localStorage.setItem(KEY, chosen)
    } catch { /* the choice lasts for this visit only */ }
  }
  return { theme, palette: theme === 'auto' ? (systemDark ? 'dark' : 'light') : theme, next }
}
