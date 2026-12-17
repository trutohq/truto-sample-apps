// What every screen shows while it loads and when it fails. Plain on purpose: design comes later.
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ApiError } from '@/lib/api'

export function Loading() {
  return <p role="status" className="text-sm text-gray-600">Loading…</p>
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-gray-600">{children}</p>
}

const CONNECTION_CODES = new Set(['not_connected', 'app_signed_out', 'missing_scope'])

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const [open, setOpen] = useState(false)
  const message = error instanceof Error ? error.message : 'Something went wrong. Try again.'
  const details = error instanceof ApiError ? error.details : null
  const toConnections = error instanceof ApiError && error.code !== null && CONNECTION_CODES.has(error.code)
  return (
    <div role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm">
      <p>{message}</p>
      <div className="mt-2 flex gap-3">
        {toConnections && (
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

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
