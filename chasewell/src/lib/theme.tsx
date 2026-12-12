import * as React from 'react'

// Dark first, with a light theme and "match the system". The choice is kept
// in the browser; index.html applies it before the page paints.
export type ThemeChoice = 'dark' | 'light' | 'system'
const KEY = 'chasewell-theme'

function systemDark() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

function readChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem(KEY)
    return saved === 'light' || saved === 'system' || saved === 'dark' ? saved : 'dark'
  } catch {
    return 'dark'
  }
}

const ThemeContext = React.createContext<{ choice: ThemeChoice; dark: boolean; setChoice: (c: ThemeChoice) => void; toggle: () => void } | null>(null)

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [choice, setChoiceState] = React.useState<ThemeChoice>(readChoice)
  const [system, setSystem] = React.useState(systemDark)
  React.useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const list = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setSystem(list.matches)
    list.addEventListener('change', onChange)
    return () => list.removeEventListener('change', onChange)
  }, [])
  const dark = choice === 'dark' || (choice === 'system' && system)
  React.useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0b0c0e' : '#fbfbfa')
  }, [dark])
  const value = React.useMemo(() => {
    const setChoice = (c: ThemeChoice) => {
      setChoiceState(c)
      try {
        localStorage.setItem(KEY, c)
      } catch {
        // Private windows may refuse storage: the theme still changes for this visit.
      }
    }
    return { choice, dark, setChoice, toggle: () => setChoice(dark ? 'light' : 'dark') }
  }, [choice, dark])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const value = React.useContext(ThemeContext)
  if (!value) throw new Error('useTheme needs ThemeProvider')
  return value
}
