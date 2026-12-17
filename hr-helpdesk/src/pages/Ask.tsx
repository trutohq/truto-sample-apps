// Ask: a person asks about leave, pay or policy, and the helpdesk answers or sends it to HR.
import { useState } from 'react'
import { Link } from 'react-router'
import { Empty, ErrorBox, Loading } from '@/components/states'
import { useAccounts, useConversation, useEmployees } from '@/lib/hooks'
import type { Turn } from '@/lib/types'

const EXAMPLES = ['How many leave days do I have left?', 'What\'s the parental leave policy?', 'My payslip looks wrong']

export function Ask() {
  const accounts = useAccounts()
  const hr = accounts.data?.apps.find((a) => a.key === 'hr')
  const hrConnected = hr?.account?.status === 'connected'
  const employees = useEmployees(hrConnected)
  if (accounts.isPending) return <Loading />
  if (accounts.isError) return <ErrorBox error={accounts.error} onRetry={() => accounts.refetch()} />
  if (hr?.account?.status === 'reconnect') {
    return (
      <p className="text-sm">
        {hr.label} needs reconnecting. Open <Link to="/connections" className="underline">Connections</Link> and press Reconnect.
      </p>
    )
  }
  if (!hrConnected) {
    return (
      <p className="text-sm">
        Connect BambooHR first, on the <Link to="/connections" className="underline">Connections</Link> page.
      </p>
    )
  }
  if (employees.isPending) return <Loading />
  if (employees.isError) return <ErrorBox error={employees.error} onRetry={() => employees.refetch()} />
  if (!employees.data.employees.length) return <Empty>BambooHR has no staff yet.</Empty>
  return <Conversation employees={employees.data.employees} />
}

function Conversation({ employees }: { employees: { id: string; name: string; jobTitle: string | null }[] }) {
  const conversation = useConversation(employees.map((e) => e.id))
  const [draft, setDraft] = useState('')
  const send = () => {
    if (!draft.trim()) return
    conversation.send(draft)
    setDraft('')
  }
  return (
    <div className="space-y-4">
      <label className="block text-sm">
        <span className="mb-1 block font-medium">Asking as</span>
        <select className="w-full max-w-md rounded border border-gray-400 p-2" value={conversation.askerId} onChange={(e) => conversation.choose(e.target.value)}>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.jobTitle ? `${e.name}, ${e.jobTitle}` : e.name}
            </option>
          ))}
        </select>
      </label>

      <section aria-label="Conversation" className="space-y-3">
        {conversation.turns.length === 0 ? <Empty>No questions yet.</Empty> : conversation.turns.map((t) => <TurnView key={t.id} turn={t} />)}
      </section>

      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        {conversation.turns.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((q) => (
              <button key={q} type="button" className="rounded border border-gray-300 px-3 py-1 text-sm" onClick={() => setDraft(q)}>
                {q}
              </button>
            ))}
          </div>
        )}
        <label className="block text-sm">
          <span className="sr-only">Question</span>
          <textarea
            className="w-full rounded border border-gray-400 p-2"
            rows={3}
            maxLength={2000}
            placeholder="Ask about leave, pay or policy"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send()
              }
            }}
          />
        </label>
        <button type="submit" className="rounded border border-gray-400 px-3 py-1 text-sm" disabled={conversation.sending || !draft.trim()}>
          {conversation.sending ? 'Sending…' : 'Send'}
        </button>
      </form>
    </div>
  )
}

function TurnView({ turn }: { turn: Turn }) {
  return (
    <div className="space-y-2 text-sm">
      <div>
        <div className="font-medium">You</div>
        <p className="whitespace-pre-wrap wrap-anywhere">{turn.question}</p>
      </div>
      {turn.answer && (
        <div>
          <div className="font-medium">HR helpdesk</div>
          <p className="whitespace-pre-wrap wrap-anywhere">{turn.answer.answer}</p>
          {turn.answer.source && (
            <p className="text-gray-600">
              Source:{' '}
              <a className="underline" href={turn.answer.source.url} target="_blank" rel="noreferrer">
                {turn.answer.source.title}
              </a>
            </p>
          )}
          {turn.answer.sentToHr && !/\bto HR\b/i.test(turn.answer.answer) && <p className="text-gray-600">Sent to HR.</p>}
        </div>
      )}
      {turn.error != null && <ErrorBox error={turn.error} />}
    </div>
  )
}
