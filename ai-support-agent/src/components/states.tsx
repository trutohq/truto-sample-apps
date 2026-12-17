// What every screen shows while it loads, when it fails, and what the server
// said about the help desks it could not read. Plain on purpose: design comes later.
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
  const message = error instanceof Error ? error.message : 'Something went wrong. Try again.'
  const details = error instanceof ApiError ? error.details : null
  return <Notice tone="error" message={message} details={details} onRetry={onRetry} />
}

// A sentence in a box, with the raw text behind "Show details".
export function Notice({ tone, message, details, onRetry, children }: { tone: 'error' | 'warning'; message: ReactNode; details?: string | null; onRetry?: () => void; children?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const colours = tone === 'error' ? 'border-red-300 bg-red-50' : 'border-amber-300 bg-amber-50'
  return (
    <div role="alert" className={`rounded border p-3 text-sm ${colours}`}>
      <p>{message}</p>
      {(onRetry || details || children) && (
        <div className="mt-2 flex flex-wrap gap-3">
          {children}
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
      )}
      {open && details && <pre className="mt-2 whitespace-pre-wrap break-all text-xs text-gray-700">{details}</pre>}
    </div>
  )
}

const RECONNECT_CODES = new Set(['not_connected', 'needs_reconnect', 'app_signed_out', 'missing_scope', 'articles_access'])

const ConnectionsLink = () => (
  <Link to="/connections" className="underline">
    Go to Connections
  </Link>
)

// The help desks the server could not read, their help center articles, and
// the lists it stopped reading early.
export function Problems({ meta }: { meta: Meta }) {
  const articleProblems = (Object.keys(meta.articles) as (keyof Meta['articles'])[]).flatMap((key) => {
    const problem = meta.articles[key]?.problem
    return problem ? [{ key, problem }] : []
  })
  if (!meta.problems.length && !meta.capped.length && !articleProblems.length) return null
  return (
    <div className="space-y-2">
      {meta.problems.map((p) => (
        <Notice key={p.app} tone="warning" message={<><strong>{p.label}:</strong> {p.error}</>} details={p.details}>
          {RECONNECT_CODES.has(p.code) && <ConnectionsLink />}
        </Notice>
      ))}
      {articleProblems.map(({ key, problem }) => (
        <Notice key={`articles-${key}`} tone="warning" message={<><strong>{key === 'zendesk' ? 'Zendesk' : 'Intercom'}:</strong> {problem.error}</>} details={problem.details}>
          {RECONNECT_CODES.has(problem.code) && <ConnectionsLink />}
        </Notice>
      ))}
      {meta.capped.length > 0 && (
        <p className="rounded border border-gray-300 bg-gray-50 p-3 text-sm">
          Some lists are long, so the app read only the newest part of them: {meta.capped.join(', ')}.
        </p>
      )}
    </div>
  )
}

export const formatTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'

export const customerName = (c: { name: string | null; email: string | null } | null) => c?.name || c?.email || 'Unknown customer'
