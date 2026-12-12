import * as React from 'react'
import type { Tone } from './api'

// The app's shared screen state: which overlays are open, the customer the
// keyboard and command menu act on, the tone picked for each reminder, and
// the reminders being written.
interface UiState {
  commandOpen: boolean
  setCommandOpen: (open: boolean) => void
  helpOpen: boolean
  setHelpOpen: (open: boolean) => void
  hoodOpen: boolean
  setHoodOpen: (open: boolean) => void
  activeCustomerId: string | null
  setActiveCustomerId: (id: string | null) => void
  toneFor: Record<string, Tone>
  setTone: (customerId: string, tone: Tone) => void
  pending: ReadonlySet<string>
  setPending: (customerId: string, on: boolean) => void
}

const UiContext = React.createContext<UiState | null>(null)

export function UiProvider({ children }: { children: React.ReactNode }) {
  const [commandOpen, setCommandOpen] = React.useState(false)
  const [helpOpen, setHelpOpen] = React.useState(false)
  const [hoodOpen, setHoodOpen] = React.useState(false)
  const [activeCustomerId, setActiveCustomerId] = React.useState<string | null>(null)
  const [toneFor, setToneFor] = React.useState<Record<string, Tone>>({})
  const [pending, setPendingSet] = React.useState<ReadonlySet<string>>(new Set())
  const value = React.useMemo<UiState>(
    () => ({
      commandOpen,
      setCommandOpen,
      helpOpen,
      setHelpOpen,
      hoodOpen,
      setHoodOpen,
      activeCustomerId,
      setActiveCustomerId,
      toneFor,
      setTone: (id, tone) => setToneFor((old) => ({ ...old, [id]: tone })),
      pending,
      setPending: (id, on) =>
        setPendingSet((old) => {
          const next = new Set(old)
          if (on) next.add(id)
          else next.delete(id)
          return next
        }),
    }),
    [commandOpen, helpOpen, hoodOpen, activeCustomerId, toneFor, pending]
  )
  return <UiContext.Provider value={value}>{children}</UiContext.Provider>
}

export function useUi() {
  const value = React.useContext(UiContext)
  if (!value) throw new Error('useUi needs UiProvider')
  return value
}
