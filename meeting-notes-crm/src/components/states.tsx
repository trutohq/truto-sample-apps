// What every screen shows while it loads, when it fails, and what the server
// said about the apps it could not read. Plain on purpose: design comes later.
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ApiError } from '@/lib/api'
import type { Problem } from '@/lib/types'

export function Loading() {
  return <p role="status" className="text-sm text-gray-600">Loading…</p>
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-gray-600">{children}</p>
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const [open, setOpen] = useState(false)
  const message = error instanceof Error ? error.message : 'Something went wrong. Try again.'
  const details = error instanceof ApiError ? error.details : null
  const connect = error instanceof ApiError && CONNECT_CODES.has(error.code || '')
  return (
    <div role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm">
      <p>{message}</p>
      <div className="mt-2 flex gap-3">
        {onRetry && (
          <button type="button" className="underline" onClick={onRetry}>
            Try again
          </button>
        )}
        {connect && (
          <Link to="/connections" className="underline">
            Go to Connections
          </Link>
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

const CONNECT_CODES = new Set(['not_connected', 'needs_reconnect', 'app_signed_out', 'missing_scope'])

// The apps the server could not read, one sentence each.
export function Problems({ problems }: { problems: Problem[] }) {
  if (!problems.length) return null
  return (
    <div className="space-y-2">
      {problems.map((p) => (
        <div key={p.app} role="alert" className="rounded border border-amber-300 bg-amber-50 p-3 text-sm">
          <p>{p.error}</p>
          {CONNECT_CODES.has(p.code) && (
            <Link to="/connections" className="underline">
              Go to Connections
            </Link>
          )}
        </div>
      ))}
    </div>
  )
}

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
