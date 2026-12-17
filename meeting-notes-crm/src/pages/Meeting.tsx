// Meeting: the transcript, Claude's summary, and the checklist of CRM changes.
// Only the ticked changes are written, with the values the server kept.
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { ErrorBox, Loading, Problems, formatTime } from '@/components/states'
import { useApply, useDemoTranscripts, useMeeting, usePickDeal, useSaveTranscript, useSummarize } from '@/lib/hooks'
import type { ApplyResult, Change, DealView, MeetingView } from '@/lib/types'

export function Meeting() {
  const id = useParams().id || ''
  const view = useMeeting(id)
  if (view.isPending) return <Loading />
  if (view.isError)
    return (
      <div className="space-y-2">
        <ErrorBox error={view.error} onRetry={() => view.refetch()} />
        <Link to="/" className="text-sm underline">
          Back to Meetings
        </Link>
      </div>
    )
  return <MeetingBody id={id} view={view.data} />
}

function MeetingBody({ id, view }: { id: string; view: MeetingView }) {
  const { meeting } = view
  const people = meeting.attendees.map((a) => a.name || a.email).join(', ')
  return (
    <div className="space-y-6">
      <div>
        <Link to="/" className="text-sm underline">
          Back to Meetings
        </Link>
        <h2 className="mt-2 text-lg font-semibold">{meeting.title}</h2>
        <p className="text-sm text-gray-600">
          {formatTime(meeting.start)} · {people}
        </p>
      </div>
      <Problems problems={view.problems} />
      <DealSection id={id} view={view} />
      <NotesSection id={id} view={view} />
      {view.proposal && <ChangesSection key={view.proposal.id} id={id} view={view} />}
    </div>
  )
}

const money = (v: DealView['amount']) => {
  if (v === null || v === '') return '—'
  const n = Number(v)
  return Number.isFinite(n) ? n.toLocaleString('en-US') : String(v)
}
const day = (v: string | null) => (v ? v.slice(0, 10) : '—')

function DealSection({ id, view }: { id: string; view: MeetingView }) {
  const pick = usePickDeal(id)
  const { deal, crm } = view
  if (!crm) return null
  const choices = view.deals
  return (
    <section className="space-y-2 text-sm">
      <h3 className="font-semibold">Deal</h3>
      {deal ? (
        <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-1">
          <dt className="text-gray-600">Name</dt>
          <dd>
            {deal.name} ({crm.label})
          </dd>
          <dt className="text-gray-600">Stage</dt>
          <dd>{deal.stageLabel || '—'}</dd>
          <dt className="text-gray-600">Amount</dt>
          <dd>{money(deal.amount)}</dd>
          <dt className="text-gray-600">Close date</dt>
          <dd>{day(deal.closeDate)}</dd>
          <dt className="text-gray-600">Next step</dt>
          <dd>{deal.nextStep || '—'}</dd>
        </dl>
      ) : (
        <p>{view.noDeal}</p>
      )}
      {choices.length > 0 && (
        <label className="flex flex-wrap items-center gap-2">
          <span>{deal ? 'Change deal' : 'Pick a deal'}</span>
          <select
            className="rounded border border-gray-400 px-2 py-1"
            value={deal?.id || ''}
            disabled={pick.isPending}
            onChange={(e) => e.target.value && pick.mutate(e.target.value)}
          >
            {!deal && <option value="">Pick a deal</option>}
            {orderedChoices(view).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {pick.isError && <ErrorBox error={pick.error} />}
    </section>
  )
}

// The deal shown first, then the other matches, then every other deal.
function orderedChoices(view: MeetingView) {
  const first = [...(view.deal ? [{ id: view.deal.id, name: view.deal.name }] : []), ...view.otherDeals]
  const seen = new Set(first.map((d) => d.id))
  return [...first, ...view.deals.filter((d) => !seen.has(d.id))]
}

// The transcript and its summary. Write summary always works from the text in
// the box: when it differs from the saved copy, it saves it first. Picking a
// sample call or a file only fills the box; nothing is saved over the old
// transcript until Write summary.
function NotesSection({ id, view }: { id: string; view: MeetingView }) {
  const save = useSaveTranscript(id)
  const summarize = useSummarize(id)
  const demo = useDemoTranscripts()
  const [text, setText] = useState(view.transcript?.text || '')
  const [origin, setOrigin] = useState<{ source: 'paste' | 'upload' | 'demo'; name?: string }>({ source: 'paste' })
  const [fileError, setFileError] = useState<string | null>(null)
  const saved = view.transcript
  const changed = text !== (saved?.text || '')
  const busy = save.isPending || summarize.isPending
  const p = view.proposal
  const fill = (body: string, from: typeof origin) => {
    setText(body)
    setOrigin(from)
    save.reset()
  }
  const write = async () => {
    summarize.reset()
    if (changed) {
      try {
        const next = await save.mutateAsync({ text, ...origin })
        // The server keeps plain line ends; show what it kept.
        setText(next.transcript?.text ?? text)
      } catch {
        return
      }
    }
    summarize.mutate()
  }
  return (
    <>
    <section className="space-y-2 text-sm">
      <h3 className="font-semibold">Transcript</h3>
      {demo.data && (
        <label className="flex flex-wrap items-center gap-2">
          <span>Demo transcript</span>
          <select
            className="rounded border border-gray-400 px-2 py-1"
            value=""
            disabled={busy}
            onChange={(e) => {
              const t = demo.data.transcripts.find((x) => x.id === e.target.value)
              if (t) fill(t.text, { source: 'demo', name: t.title })
            }}
          >
            <option value="">Pick a sample call</option>
            {demo.data.transcripts.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="block">
        <span className="sr-only">Transcript</span>
        <textarea
          className="h-48 w-full rounded border border-gray-400 p-2 font-mono text-xs"
          value={text}
          disabled={busy}
          onChange={(e) => fill(e.target.value, { source: 'paste' })}
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex flex-wrap items-center gap-2">
          <span>Upload a transcript (.txt, .vtt, .srt)</span>
          <input
            type="file"
            accept=".txt,.vtt,.srt,text/plain,text/vtt"
            disabled={busy}
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              setFileError(null)
              try {
                fill(await f.text(), { source: 'upload', name: f.name })
              } catch {
                setFileError("This file couldn't be read. Save it as plain text, then try again.")
              }
            }}
          />
        </label>
        <span className="text-gray-600">{text.length.toLocaleString('en-US')} characters</span>
      </div>
      {fileError && <p role="alert">{fileError}</p>}
      {saved && !changed && <p className="text-gray-600">Saved{saved.name ? `: ${saved.name}` : ''}.</p>}
    </section>
    <section className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="rounded border border-gray-400 px-3 py-1"
          disabled={!text.trim() || busy || !view.aiReady}
          onClick={write}
        >
          {save.isPending ? 'Saving…' : summarize.isPending ? 'Writing summary…' : p && !changed ? 'Write summary again' : 'Write summary'}
        </button>
        {!text.trim() && <span className="text-gray-600">Add a transcript first.</span>}
        {text.trim() && !view.aiReady && <span className="text-gray-600">Add ANTHROPIC_API_KEY to .env to write summaries.</span>}
      </div>
      {save.isError && <ErrorBox error={save.error} />}
      {summarize.isError && <ErrorBox error={summarize.error} onRetry={write} />}
      {p && (
        <div className="space-y-3">
          <div>
            <h3 className="font-semibold">Summary</h3>
            <p className="whitespace-pre-wrap">{p.summary}</p>
          </div>
          <div>
            <h3 className="font-semibold">Next steps</h3>
            {p.nextSteps.length ? (
              <ul className="list-disc pl-6">
                {p.nextSteps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            ) : (
              <p className="text-gray-600">None found.</p>
            )}
          </div>
          <div>
            <h3 className="font-semibold">Risks</h3>
            {p.risks.length ? (
              <ul className="list-disc pl-6">
                {p.risks.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            ) : (
              <p className="text-gray-600">None found.</p>
            )}
          </div>
          {changed && <p className="text-gray-600">From the saved transcript. Write summary to update.</p>}
        </div>
      )}
    </section>
    </>
  )
}

function shown(change: Change, side: 'before' | 'after') {
  if (side === 'before') {
    if (change.field === 'contact') return '—'
    if (change.beforeText !== undefined) return change.beforeText || '—'
    if (change.field === 'amount') return money(change.before as DealView['amount'])
    if (change.field === 'closeDate') return day(change.before as string | null)
    return change.before === null ? '—' : String(change.before)
  }
  if (change.afterText !== undefined) return change.afterText
  if (change.field === 'amount') return money(change.after as number)
  return String(change.after)
}

// The columns of the changes list from sm up: Apply, Field, Now, Proposed, Why.
const ROW = 'sm:grid-cols-[4rem_8rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)] sm:gap-x-3'

function ChangesSection({ id, view }: { id: string; view: MeetingView }) {
  const apply = useApply(id)
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [results, setResults] = useState<Record<string, ApplyResult>>({})
  const p = view.proposal!
  const open = p.changes.filter((c) => !c.applied)
  const toggle = (changeId: string) =>
    setTicked((now) => {
      const next = new Set(now)
      if (next.has(changeId)) next.delete(changeId)
      else next.add(changeId)
      return next
    })
  return (
    <section className="space-y-2 text-sm">
      <h3 className="font-semibold">Proposed CRM changes</h3>
      {!p.hasDeal ? (
        <p className="text-gray-600">Pick a deal to propose CRM changes.</p>
      ) : !p.changes.length ? (
        <p className="text-gray-600">No changes to propose.</p>
      ) : (
        <>
          {/* A table from sm up; below sm each change is a stacked block with its own labels. */}
          <ul className="text-left">
            <li aria-hidden="true" className={`hidden border-b border-gray-300 py-1 font-medium sm:grid ${ROW}`}>
              <span>Apply</span>
              <span>Field</span>
              <span>Now</span>
              <span>Proposed</span>
              <span>Why</span>
            </li>
            {p.changes.map((c) => {
              const result = results[c.id]
              return (
                <li key={c.id} className={`grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 border-b border-gray-200 py-2 sm:items-start ${ROW}`}>
                  <span className="row-span-4 sm:row-span-1">
                    {c.applied ? (
                      <span>Applied</span>
                    ) : (
                      <input type="checkbox" aria-label={`Apply ${c.label}`} checked={ticked.has(c.id)} disabled={apply.isPending} onChange={() => toggle(c.id)} />
                    )}
                  </span>
                  <span className="font-medium sm:font-normal">{c.label}</span>
                  <span className="break-words">
                    <span className="text-gray-600 sm:hidden">Now: </span>
                    <span>{shown(c, 'before')}</span>
                  </span>
                  <span className="break-words">
                    <span className="text-gray-600 sm:hidden">Proposed: </span>
                    <span>{shown(c, 'after')}</span>
                    {result && !result.ok && (
                      <span role="alert" className="mt-1 block text-red-700">
                        {result.error}
                      </span>
                    )}
                  </span>
                  <span className="break-words italic text-gray-700">“{c.why}”</span>
                </li>
              )
            })}
          </ul>
          {open.length > 0 && (
            <button
              type="button"
              className="rounded border border-gray-400 px-3 py-1"
              disabled={apply.isPending || ![...ticked].some((t) => open.some((c) => c.id === t))}
              onClick={() =>
                apply.mutate([...ticked], {
                  onSuccess: (answer) => {
                    setResults(Object.fromEntries(answer.results.map((r) => [r.id, r])))
                    setTicked(new Set(answer.results.filter((r) => !r.ok).map((r) => r.id)))
                  },
                })
              }
            >
              {apply.isPending ? 'Applying…' : 'Apply selected'}
            </button>
          )}
          {apply.isError && <ErrorBox error={apply.error} />}
        </>
      )}
      {p.dropped.length > 0 && (
        <div className="text-gray-600">
          <p>Left out:</p>
          <ul className="list-disc pl-6">
            {p.dropped.map((d, i) => (
              <li key={i}>{`${d.label}: ${d.reason}`}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
