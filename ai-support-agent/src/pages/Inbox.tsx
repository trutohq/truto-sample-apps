// Inbox: the open tickets from every connected help desk, newest first, with
// what the app did with each one so far.
import { Link } from 'react-router'
import { customerName, Empty, ErrorBox, formatTime, Loading, Problems } from '@/components/states'
import { useInbox } from '@/lib/hooks'
import type { InboxResponse, RowState, TicketRow } from '@/lib/types'

const LABELS: Record<string, string> = { zendesk: 'Zendesk', intercom: 'Intercom' }

// Which statuses count as open, said on the page for each connected help desk.
const OPEN_MEANS: Record<string, string> = {
  zendesk: 'Zendesk tickets that are New or Open',
  intercom: 'Intercom conversations that are open',
}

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
      {connected.length > 0 && <p className="text-sm text-gray-600">Open means {connected.map((k) => OPEN_MEANS[k]).join(', and ')}.</p>}
      <Summary data={data} />
      {connected.length > 0 && !data.tickets.length && <Empty>No open tickets. Press Refresh to read your help desks again.</Empty>}
      {data.tickets.length > 0 && (
        <ul className="divide-y divide-gray-200">
          {data.tickets.map((t) => (
            <Row key={t.key} ticket={t} />
          ))}
        </ul>
      )}
    </div>
  )
}

function Summary({ data }: { data: InboxResponse }) {
  const needs = data.tickets.filter((t) => t.state === 'needs_human' || t.state === 'error' || t.state === 'unconfirmed').length
  const ready = data.tickets.filter((t) => t.state === 'ready').length
  if (!data.tickets.length) return null
  return (
    <p className="text-sm">
      {data.tickets.length} open · {ready} with a draft ready · {needs} need a human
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
