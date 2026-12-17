// What every screen shows while it loads and when it fails. Plain on
// purpose: design comes later.
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ApiError } from '@/lib/api'
import type { Recommendation, Result } from '@/lib/types'

export function Loading() {
  return <p role="status" className="text-sm text-gray-600">Loading…</p>
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-gray-600">{children}</p>
}

// Errors a person fixes on the Connections page.
const CONNECTION_CODES = ['not_connected', 'needs_reconnect', 'app_signed_out', 'missing_scope']

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const [open, setOpen] = useState(false)
  const message = error instanceof Error ? error.message : 'Something went wrong. Try again.'
  const details = error instanceof ApiError ? error.details : null
  const code = error instanceof ApiError ? error.code : null
  return (
    <div role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm">
      <p>{message}</p>
      <div className="mt-2 flex gap-3">
        {code && CONNECTION_CODES.includes(code) && (
          <Link to="/connections" className="underline">
            Go to Connections
          </Link>
        )}
        {onRetry && (
          <button type="button" className="underline" onClick={onRetry}>
            Try again
          </button>
        )}
        {details && (
          <button type="button" className="underline" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide details' : 'Show details'}
          </button>
        )}
      </div>
      {open && details && <pre className="mt-2 whitespace-pre-wrap break-all text-xs text-gray-700">{details}</pre>}
    </div>
  )
}

export const RESULT_LABEL: Record<Result, string> = { met: 'Met', partly: 'Partly', not_met: 'Not met', no_evidence: 'Not shown' }
export const RECOMMENDATION_LABEL: Record<Recommendation, string> = { advance: 'Advance', maybe: 'Maybe', reject: 'Reject' }

export const formatDay = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'

export const formatSlot = (start: string, end: string, timeZone: string) => {
  const day = new Date(start).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone })
  const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone })
  return `${day}, ${time(start)}–${time(end)}`
}
