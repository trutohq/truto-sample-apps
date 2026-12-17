// Ticket: the conversation, and Claude's draft to approve and post, edit, or
// hand to a human. Messages show as plain text: the server turned their HTML
// into text, and the page never renders HTML from a help desk.
import { Link, useParams } from 'react-router'
import { DraftPanel } from '@/components/DraftPanel'
import { customerName, ErrorBox, formatTime, Loading } from '@/components/states'
import { useTicket } from '@/lib/hooks'
import type { Message } from '@/lib/types'

export function Ticket() {
  const { app = '', id = '' } = useParams()
  const ticket = useTicket(app, id)
  return (
    <div className="space-y-4">
      <Link to="/" className="text-sm underline">
        Back to Inbox
      </Link>
      {ticket.isPending ? (
        <Loading />
      ) : ticket.isError ? (
        <ErrorBox error={ticket.error} onRetry={() => ticket.refetch()} />
      ) : (
        <>
          <div>
            <h2 className="text-lg font-semibold">{ticket.data.subject}</h2>
            <p className="text-sm text-gray-600">
              {customerName(ticket.data.customer)}
              {ticket.data.customer?.email && ticket.data.customer.name ? ` (${ticket.data.customer.email})` : ''} · {ticket.data.appLabel} #{ticket.data.id} ·{' '}
              {ticket.data.status}
            </p>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <section aria-label="Conversation" className="space-y-3">
              {ticket.data.messages.length ? (
                ticket.data.messages.map((m) => <MessageItem key={m.id} message={m} />)
              ) : (
                <p className="text-sm text-gray-600">This ticket has no messages the app can show.</p>
              )}
            </section>
            <DraftPanel key={`${ticket.data.key}:${ticket.data.draft.reply ?? ''}`} ticket={ticket.data} />
          </div>
        </>
      )}
    </div>
  )
}

function MessageItem({ message }: { message: Message }) {
  return (
    <article className={`rounded border p-3 text-sm ${message.internal ? 'border-amber-300 bg-amber-50' : 'border-gray-300'}`}>
      <header className="mb-1 text-gray-600">
        <span className="font-medium text-gray-900">{message.author.name}</span>
        {message.author.role === 'customer' ? ' · Customer' : ''}
        {message.internal ? ' · Internal note' : ''} · {formatTime(message.at)}
      </header>
      <p className="whitespace-pre-wrap break-words">{message.text}</p>
    </article>
  )
}
