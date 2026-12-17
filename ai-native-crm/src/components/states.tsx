// What every screen shows while it loads, when it fails, and what the server
// said about the apps it could not read. Plain on purpose: design comes later.
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ApiError } from '@/lib/api'
import type { Meta } from '@/lib/types'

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
  return (
    <div role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm">
      <p>{message}</p>
      <div className="mt-2 flex gap-3">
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

// The apps the server could not read, and the lists it stopped reading early.
export function Problems({ meta }: { meta: Meta }) {
  if (!meta.problems.length && !meta.capped.length) return null
  return (
    <div className="space-y-2">
      {meta.problems.map((p) => (
        <div key={p.app} role="alert" className="rounded border border-amber-300 bg-amber-50 p-3 text-sm">
          <p>
            <strong>{p.label}:</strong> {p.error}
          </p>
          {(p.code === 'not_connected' || p.code === 'needs_reconnect' || p.code === 'app_signed_out' || p.code === 'missing_scope') && (
            <Link to="/connections" className="underline">
              Go to Connections
            </Link>
          )}
        </div>
      ))}
      {meta.capped.length > 0 && (
        <p className="rounded border border-gray-300 bg-gray-50 p-3 text-sm">
          Some lists are long, so the app read only the first part of them: {meta.capped.join(', ')}.
        </p>
      )}
    </div>
  )
}

export const formatDay = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
