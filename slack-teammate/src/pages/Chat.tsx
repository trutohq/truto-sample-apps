// Chat: ask the teammate here as you would in Slack. Pick a thread for
// "summarise this thread" and "file a bug from this thread".
import { useState, type FormEvent } from 'react'
import { PendingAction } from '@/components/PendingAction'
import { Empty, ErrorBox, WithLinks } from '@/components/states'
import { useChat, useThreads, type ChatTurn } from '@/lib/hooks'
import type { Thread } from '@/lib/types'

export const EXAMPLES = ["What's blocking the launch?", 'File a bug from this thread', 'Find the pricing doc', 'Summarise this thread']

const threadKey = (t: { channel: string; ts: string }) => `${t.channel}|${t.ts}`

export function Chat() {
  const threads = useThreads()
  const { turns, send, reset } = useChat()
  const [text, setText] = useState('')
  const [picked, setPicked] = useState('')
  const list = threads.data?.threads || []
  const thread = list.find((t) => threadKey(t) === picked) || null

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const message = text.trim()
    if (!message || send.isPending) return
    send.mutate({ text: message, thread: thread ? { channel: thread.channel, ts: thread.ts } : null }, { onSuccess: () => setText('') })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label className="flex w-full min-w-0 flex-col gap-1">
          Thread
          <select className="w-full max-w-md rounded border border-gray-400 px-2 py-1" value={picked} onChange={(e) => setPicked(e.target.value)}>
            <option value="">No thread</option>
            {list.map((t) => (
              <option key={threadKey(t)} value={threadKey(t)}>
                {threadLabel(t)}
              </option>
            ))}
          </select>
        </label>
        {turns.length > 0 && (
          <button type="button" className="underline" onClick={reset}>
            New chat
          </button>
        )}
      </div>
      {threads.isError && <ErrorBox error={threads.error} onRetry={() => threads.refetch()} />}

      <div className="flex flex-wrap gap-2 text-sm">
        {EXAMPLES.map((e) => (
          <button key={e} type="button" className="rounded border border-gray-400 px-2 py-1" onClick={() => setText(e)}>
            {e}
          </button>
        ))}
      </div>

      <ol aria-label="Conversation" className="space-y-3">
        {turns.length === 0 && (
          <li>
            <Empty>Ask the teammate something, or pick an example.</Empty>
          </li>
        )}
        {turns.map((turn) => (
          <Turn key={turn.id} turn={turn} />
        ))}
        {send.isPending && (
          <li role="status" className="text-sm text-gray-600">
            The teammate is working…
          </li>
        )}
      </ol>

      <form onSubmit={submit} className="flex gap-2">
        <label className="sr-only" htmlFor="message">
          Message
        </label>
        <input
          id="message"
          className="flex-1 rounded border border-gray-400 px-2 py-1 text-sm"
          placeholder="Message @teammate"
          maxLength={4000}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="rounded border border-gray-700 px-3 py-1 text-sm font-medium" disabled={send.isPending || !text.trim()}>
          {send.isPending ? 'Sending…' : 'Send'}
        </button>
      </form>
    </div>
  )
}

function threadLabel(t: Thread) {
  const text = t.text.length > 60 ? `${t.text.slice(0, 59)}…` : t.text
  return `#${t.channelName || t.channel} · ${t.user}: ${text}${t.replies ? ` (${t.replies})` : ''}`
}

function Turn({ turn }: { turn: ChatTurn }) {
  if (turn.who === 'error') return <li><ErrorBox error={turn.error} /></li>
  return (
    <li className="text-sm">
      <div className="font-medium">{turn.who === 'you' ? 'You' : 'Teammate'}</div>
      <p className="whitespace-pre-wrap break-words">{turn.who === 'teammate' ? <WithLinks text={turn.text} /> : turn.text}</p>
      {turn.who === 'teammate' && turn.reads.length > 0 && (
        <p className="mt-1 text-gray-600">Read: {turn.reads.map((r) => `${r.app} · ${r.what}`).join('; ')}</p>
      )}
      {turn.who === 'teammate' &&
        turn.actions.map((a) => (
          <div key={a.id} className="mt-2">
            <PendingAction action={a} />
          </div>
        ))}
    </li>
  )
}
