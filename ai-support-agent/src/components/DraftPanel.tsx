// Claude's draft for one ticket: its sources and confidence, the reply to
// edit, and the three choices. Nothing is posted until the person presses
// Approve and post; an internal note is the default.
import { useState } from 'react'
import { ErrorBox, formatTime, Notice } from '@/components/states'
import { ApiError } from '@/lib/api'
import { useHand, usePost, useRedraft } from '@/lib/hooks'
import type { TicketResponse } from '@/lib/types'

const CONFIDENCE: Record<string, string> = { high: 'High', medium: 'Medium', low: 'Low' }

// Only web links open from the page.
export const safeUrl = (url: string | null) => {
  if (!url) return null
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null
  } catch {
    return null
  }
}

export function DraftPanel({ ticket }: { ticket: TicketResponse }) {
  const { draft, post, handed } = ticket
  // What the person typed. Until they type, the box shows Claude's draft, so a
  // draft that arrives later fills it; once they type, their text stays.
  const [typed, setTyped] = useState<string | null>(null)
  const text = typed ?? draft.reply ?? ''
  const [isPublic, setIsPublic] = useState(false)
  const posting = usePost(ticket.app, ticket.id)
  const redraft = useRedraft(ticket.app, ticket.id)
  const hand = useHand(ticket.app, ticket.id)
  const drafting = draft.state === 'drafting' || draft.state === 'not_drafted'
  const postError = posting.error instanceof ApiError ? posting.error : null
  const unconfirmed = post?.state === 'unconfirmed' || postError?.code === 'unconfirmed'
  const busy = posting.isPending || hand.isPending

  if (post?.state === 'posted') {
    return (
      <section aria-label="Reply" className="space-y-3 text-sm">
        <h3 className="font-semibold">Reply</h3>
        <p role="status" className="rounded border border-green-400 bg-green-50 p-3">
          Posted as {post.isPublic ? 'a public reply' : 'an internal note'} on {formatTime(post.at)}.
          {ticket.demo && ' In the demo, nothing was sent.'}
        </p>
        {post.text && <p className="whitespace-pre-wrap break-words rounded border border-gray-300 p-3">{post.text}</p>}
        {posting.isError && <ErrorBox error={posting.error} />}
        {!post.isPublic && post.text && (
          <button
            type="button"
            className="rounded border border-gray-400 px-3 py-1 disabled:opacity-50"
            disabled={posting.isPending}
            onClick={() => posting.mutate({ text: post.text!, public: true })}
          >
            {posting.isPending ? 'Posting…' : 'Post as public reply'}
          </button>
        )}
      </section>
    )
  }

  const send = (checked = false) => posting.mutate({ text, public: isPublic, ...(checked ? { checked: true } : {}) })

  return (
    <section aria-label="Reply" className="space-y-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Reply</h3>
        {draft.confidence && draft.state !== 'drafting' && <span className="text-gray-600">Confidence: {CONFIDENCE[draft.confidence]}</span>}
      </div>

      {handed && (
        <Notice tone="warning" message={`Handed to a human on ${formatTime(handed.at)}. The app won't draft for this ticket again until you take it back.`}>
          <button type="button" className="underline" disabled={hand.isPending} onClick={() => hand.mutate(false)}>
            Take it back
          </button>
        </Notice>
      )}

      {drafting && <p role="status" className="text-gray-600">{draft.reply ? 'Claude is writing a new draft…' : 'Claude is writing a draft…'}</p>}

      {!handed && !drafting && draft.state === 'error' && (
        <Notice tone="error" message={draft.error || 'Claude couldn\'t write a draft.'} details={draft.details} onRetry={() => redraft.mutate()} />
      )}

      {!handed && !drafting && draft.state !== 'error' && draft.needsHuman && (
        <div role="alert" className="rounded border border-amber-400 bg-amber-50 p-3">
          <p className="font-medium">Needs a human</p>
          <ul className="list-disc pl-5">
            {draft.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}

      {draft.reason && !drafting && <p className="text-gray-600">{draft.reason}</p>}

      {draft.sources.length > 0 && !drafting && (
        <div>
          <p className="font-medium">Sources</p>
          <ul className="list-disc pl-5">
            {draft.sources.map((s) => {
              const url = safeUrl(s.url)
              return (
                <li key={s.id}>
                  {url ? (
                    <a href={url} target="_blank" rel="noopener noreferrer" className="underline">
                      {s.title}
                    </a>
                  ) : (
                    s.title
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <div>
        <label htmlFor="reply" className="mb-1 block font-medium">
          Reply text
        </label>
        <textarea
          id="reply"
          className="block min-h-48 w-full rounded border border-gray-400 p-2"
          value={text}
          disabled={busy}
          placeholder={drafting ? '' : 'Write the reply.'}
          onChange={(e) => setTyped(e.target.value)}
        />
      </div>

      <fieldset className="space-y-1">
        <legend className="font-medium">Post as</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="visibility" checked={!isPublic} onChange={() => setIsPublic(false)} />
          Internal note
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="visibility" checked={isPublic} onChange={() => setIsPublic(true)} />
          Public reply to the customer
        </label>
      </fieldset>

      {unconfirmed ? (
        <Notice
          tone="error"
          message={postError?.code === 'unconfirmed' ? postError.message : `The app couldn't confirm the last reply reached ${ticket.appLabel}. Look at the ticket in ${ticket.appLabel}, and post again only if the reply isn't there.`}
          details={postError?.details}
        >
          <button type="button" className="underline" disabled={busy || !text.trim()} onClick={() => send(true)}>
            I checked: post again
          </button>
        </Notice>
      ) : (
        posting.isError && <ErrorBox error={posting.error} />
      )}
      {redraft.isError && <ErrorBox error={redraft.error} />}
      {hand.isError && <ErrorBox error={hand.error} />}

      <div className="flex flex-wrap gap-2">
        {!unconfirmed && (
          <button type="button" className="rounded bg-gray-900 px-3 py-1 text-white disabled:opacity-50" disabled={busy || !text.trim()} onClick={() => send()}>
            {posting.isPending ? 'Posting…' : 'Approve and post'}
          </button>
        )}
        {!handed && (
          <button type="button" className="rounded border border-gray-400 px-3 py-1" disabled={busy} onClick={() => hand.mutate(true)}>
            Hand to human
          </button>
        )}
        <button type="button" className="rounded border border-gray-400 px-3 py-1" disabled={busy || drafting || redraft.isPending}
          onClick={() => {
            // Asking for a new draft puts Claude's text back in the box.
            setTyped(null)
            redraft.mutate()
          }}
        >
          Draft again
        </button>
      </div>
      {ticket.demo && <p className="text-gray-600">In the demo, nothing is sent to a help desk.</p>}
    </section>
  )
}
