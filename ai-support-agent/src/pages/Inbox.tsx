// Inbox: the open tickets from every connected help desk, newest first, with
// what the app did with each one so far.
import { useState } from 'react'
import { Link } from 'react-router'
import { customerName, Empty, ErrorBox, formatTime, Loading, Problems } from '@/components/states'
import { useInbox } from '@/lib/hooks'
import type { InboxResponse, RowState, TicketRow } from '@/lib/types'

const LABELS: Record<string, string> = { zendesk: 'Zendesk', intercom: 'Intercom' }

export const STATE_LABELS: Record<RowState, string> = {
  not_drafted: 'Not drafted yet',
  drafting: 'Drafting…',
  ready: 'Draft ready',
  needs_human: 'Needs a human',
  error: 'Couldn\'t draft',
  posted: 'Posted',
  unconfirmed: 'Check if posted',
  handed: 'Handed to a human',
}

const STATE_STYLES: Partial<Record<RowState, string>> = {
  needs_human: 'border-amber-400 bg-amber-50',
  error: 'border-red-300 bg-red-50',
  unconfirmed: 'border-red-300 bg-red-50',
  ready: 'border-green-400 bg-green-50',
}

export function Inbox() {
  const inbox = useInbox()
  const [filter, setFilter] = useState<Filter>('all')
  if (inbox.isPending) return <Loading />
  if (inbox.isError) return <ErrorBox error={inbox.error} onRetry={() => inbox.refetch()} />
  const data = inbox.data
  const connected = (Object.keys(data.connected) as (keyof typeof data.connected)[]).filter((k) => data.connected[k])
  const failed = new Set(data.problems.map((p) => p.app))
  if (!connected.length && !failed.size) {
    return (
      <div className="space-y-2 text-sm">
        <p>Connect Zendesk or Intercom to see your open tickets here.</p>
        <Link to="/connections" className="underline">
          Go to Connections
        </Link>
      </div>
    )
  }
  const shown = data.tickets.filter(FILTERS[filter])
  const missing = (['zendesk', 'intercom'] as const).filter((k) => !data.connected[k] && !failed.has(k))
  return (
    <div className="space-y-4">
      <Problems meta={data} />
      {missing.length === 1 && connected.length === 1 && (
        <p className="text-sm text-gray-600">
          Only {LABELS[connected[0]]} is connected.{' '}
          <Link to="/connections" className="underline">
            Connect {LABELS[missing[0]]}
          </Link>{' '}
          to see its tickets here too.
        </p>
      )}
      <Summary data={data} filter={filter} onFilter={setFilter} />
      {connected.length > 0 && !data.tickets.length && <Empty>No open tickets. Press Refresh to read your help desks again.</Empty>}
      {data.tickets.length > 0 && !shown.length && <Empty>No tickets here now.</Empty>}
      {shown.length > 0 && (
        <ul className="divide-y divide-gray-200">
          {shown.map((t) => (
            <Row key={t.key} ticket={t} />
          ))}
        </ul>
      )}
    </div>
  )
}

type Filter = 'all' | 'ready' | 'needs'
const NEEDS: RowState[] = ['needs_human', 'error', 'unconfirmed']
const FILTERS: Record<Filter, (t: TicketRow) => boolean> = {
  all: () => true,
  ready: (t) => t.state === 'ready',
  needs: (t) => NEEDS.includes(t.state),
}

// The count line: each count also shows only those tickets.
function Summary({ data, filter, onFilter }: { data: InboxResponse; filter: Filter; onFilter: (f: Filter) => void }) {
  if (!data.tickets.length) return null
  const count = (f: Filter) => data.tickets.filter(FILTERS[f]).length
  const item = (f: Filter, label: string) => (
    <button
      type="button"
      aria-pressed={filter === f}
      className={`rounded px-1 underline ${filter === f ? 'bg-gray-900 text-white' : ''}`}
      onClick={() => onFilter(f)}
    >
      {label}
    </button>
  )
  return (
    <p className="text-sm">
      {item('all', `${data.tickets.length} open`)} · {item('ready', `${count('ready')} with a draft ready`)} · {item('needs', `${count('needs')} need a human`)}
      {data.drafting > 0 && <span className="text-gray-600"> · Claude is writing {data.drafting === 1 ? '1 draft' : `${data.drafting} drafts`}…</span>}
    </p>
  )
}

function Row({ ticket }: { ticket: TicketRow }) {
  const reason = ticket.state === 'needs_human' || ticket.state === 'error' ? ticket.reasons[0] : null
  return (
    <li className="py-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link to={`/tickets/${ticket.app}/${encodeURIComponent(ticket.id)}`} className="font-medium underline">
            {ticket.subject}
          </Link>
          <div className="text-gray-600">
            {ticket.customer ? `${customerName(ticket.customer)} · ` : ''}
            {ticket.appLabel} · {formatTime(ticket.updatedAt)}
          </div>
          {reason && <div className="text-gray-700">{reason}</div>}
        </div>
        <span className={`shrink-0 rounded border px-2 py-0.5 text-xs ${STATE_STYLES[ticket.state] || 'border-gray-300'}`}>
          {STATE_LABELS[ticket.state]}
          {ticket.state === 'ready' && ticket.confidence ? ` · ${ticket.confidence} confidence` : ''}
        </span>
      </div>
    </li>
  )
}
