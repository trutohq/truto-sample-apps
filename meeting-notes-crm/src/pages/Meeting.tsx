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
      <TranscriptSection key={view.transcript?.savedAt || 'none'} id={id} view={view} />
      <SummarySection id={id} view={view} />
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
          <span>Deal</span>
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

function TranscriptSection({ id, view }: { id: string; view: MeetingView }) {
  const save = useSaveTranscript(id)
  const demo = useDemoTranscripts()
  const [text, setText] = useState(view.transcript?.text || '')
  const [file, setFile] = useState<{ name: string; error?: string } | null>(null)
  const saved = view.transcript
  const changed = text !== (saved?.text || '')
  return (
    <section className="space-y-2 text-sm">
      <h3 className="font-semibold">Transcript</h3>
      {demo.data && (
        <label className="flex flex-wrap items-center gap-2">
          <span>Demo transcript</span>
          <select
            className="rounded border border-gray-400 px-2 py-1"
            value=""
            disabled={save.isPending}
            onChange={(e) => {
              const t = demo.data.transcripts.find((x) => x.id === e.target.value)
              if (t) {
                setText(t.text)
                save.mutate({ text: t.text, source: 'demo', name: t.title })
              }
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
        <textarea className="h-48 w-full rounded border border-gray-400 p-2 font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex flex-wrap items-center gap-2">
          <span>Upload a transcript (.txt, .vtt, .srt)</span>
          <input
            type="file"
            accept=".txt,.vtt,.srt,text/plain,text/vtt"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              try {
                const body = await f.text()
                setText(body)
                setFile({ name: f.name })
                save.mutate({ text: body, source: 'upload', name: f.name })
              } catch {
                setFile({ name: f.name, error: "This file couldn't be read. Save it as plain text, then try again." })
              }
            }}
          />
        </label>
        <button
          type="button"
          className="rounded border border-gray-400 px-3 py-1"
          disabled={save.isPending || !changed}
          onClick={() => save.mutate({ text, source: 'paste' })}
        >
          {save.isPending ? 'Saving…' : 'Save transcript'}
        </button>
        <span className="text-gray-600">{text.length.toLocaleString('en-US')} characters</span>
      </div>
      {file?.error && <p role="alert">{file.error}</p>}
      {saved && !changed && <p className="text-gray-600">Saved{saved.name ? `: ${saved.name}` : ''}.</p>}
      {save.isError && <ErrorBox error={save.error} />}
    </section>
  )
}

function SummarySection({ id, view }: { id: string; view: MeetingView }) {
  const summarize = useSummarize(id)
  const p = view.proposal
  return (
    <section className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="rounded border border-gray-400 px-3 py-1"
          disabled={!view.transcript || summarize.isPending || !view.aiReady}
          onClick={() => summarize.mutate()}
        >
          {summarize.isPending ? 'Writing summary…' : p ? 'Write summary again' : 'Write summary'}
        </button>
        {!view.transcript && <span className="text-gray-600">Add a transcript first.</span>}
        {view.transcript && !view.aiReady && <span className="text-gray-600">Add ANTHROPIC_API_KEY to .env to write summaries.</span>}
      </div>
      {summarize.isError && <ErrorBox error={summarize.error} onRetry={() => summarize.mutate()} />}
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
        </div>
      )}
    </section>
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
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-gray-300">
                  <th className="py-1 pr-3 font-medium">Apply</th>
                  <th className="py-1 pr-3 font-medium">Field</th>
                  <th className="py-1 pr-3 font-medium">Now</th>
                  <th className="py-1 pr-3 font-medium">Proposed</th>
                  <th className="py-1 font-medium">Why</th>
                </tr>
              </thead>
              <tbody>
                {p.changes.map((c) => {
                  const result = results[c.id]
                  return (
                    <tr key={c.id} className="border-b border-gray-200 align-top">
                      <td className="py-2 pr-3">
                        {c.applied ? (
                          <span>Applied</span>
                        ) : (
                          <input type="checkbox" aria-label={`Apply ${c.label}`} checked={ticked.has(c.id)} disabled={apply.isPending} onChange={() => toggle(c.id)} />
                        )}
                      </td>
                      <td className="py-2 pr-3">{c.label}</td>
                      <td className="py-2 pr-3">{shown(c, 'before')}</td>
                      <td className="py-2 pr-3">
                        {shown(c, 'after')}
                        {result && !result.ok && (
                          <p role="alert" className="mt-1 text-red-700">
                            {result.error}
                          </p>
                        )}
                      </td>
                      <td className="py-2 italic text-gray-700">“{c.why}”</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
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
