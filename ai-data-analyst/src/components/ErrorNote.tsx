import { useState } from 'react'
import { ApiError } from '@/lib/api'

// A plain sentence for what went wrong, with the raw words behind "Show details".
export function ErrorNote({ error }: { error: unknown }) {
  const [open, setOpen] = useState(false)
  const message = error instanceof Error ? error.message : 'Something went wrong.'
  const details = error instanceof ApiError ? error.details : ''
  return (
    <div role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-900">
      <p>{message}</p>
      {details && (
        <>
          <button type="button" className="mt-1 text-xs underline" onClick={() => setOpen(!open)}>
            {open ? 'Hide details' : 'Show details'}
          </button>
          {open && <pre className="mt-2 text-xs whitespace-pre-wrap break-words">{details}</pre>}
        </>
      )}
    </div>
  )
}
