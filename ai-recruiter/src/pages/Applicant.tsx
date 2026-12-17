// One applicant: profile, score breakdown, Advance, Add note and Suggest slots.
// Advance and Add note write to the ATS on the click only; Suggest slots reads.
import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Empty, ErrorBox, formatDay, formatSlot, Loading, RECOMMENDATION_LABEL, RESULT_LABEL } from '@/components/states'
import { useAddNote, useAdvance, useApplication, useScoreOne, useSuggestSlots } from '@/lib/hooks'
import type { ApplicationResponse } from '@/lib/types'

export function Applicant() {
  const { applicationId = '' } = useParams()
  const application = useApplication(applicationId)
  if (application.isPending) return <Loading />
  if (application.isError) return <ErrorBox error={application.error} onRetry={() => application.refetch()} />
  const data = application.data
  return (
    <div className="space-y-6">
      <div>
        <Link to={`/jobs/${encodeURIComponent(data.job.id)}`} className="text-sm underline">
          {data.job.title}
        </Link>
        <h2 className="text-lg font-semibold">{data.candidate.name || 'Unnamed applicant'}</h2>
      </div>
      <Profile data={data} />
      <Score data={data} id={applicationId} />
      <Advance data={data} id={applicationId} />
      <Notes data={data} id={applicationId} />
      <Slots data={data} id={applicationId} />
    </div>
  )
}

function Profile({ data }: { data: ApplicationResponse }) {
  const c = data.candidate
  const rows: [string, string][] = [
    ['Now', [c.position, c.company].filter(Boolean).join(', ')],
    ['Location', c.location],
    ['Email', c.emails.join(', ')],
    ['Phone', c.phones.join(', ')],
    ['Tags', c.tags.join(', ')],
    ['Applied', data.application.appliedAt ? formatDay(data.application.appliedAt) : ''],
  ]
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
      {rows
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-gray-600">{k}</dt>
            <dd className="break-words">{v}</dd>
          </div>
        ))}
    </dl>
  )
}

function Score({ data, id }: { data: ApplicationResponse; id: string }) {
  const again = useScoreOne(id)
  const s = data.score
  return (
    <section className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-semibold">Score</h3>
        {s &&
          (s.checkByHand ? (
            <span>Check by hand: the profile uses the applicant's name</span>
          ) : s.score === null ? (
            <span>Not enough to score</span>
          ) : (
            <span>{s.score}/10 · Suggests {RECOMMENDATION_LABEL[s.recommendation]}</span>
          ))}
        {s && !s.checkByHand && <span className="text-gray-600">by {s.by}</span>}
        {data.mustHaves.length > 0 && !s?.checkByHand && (
          <button type="button" className="ml-auto rounded border border-gray-400 px-3 py-1" disabled={again.isPending} onClick={() => again.mutate()}>
            {again.isPending ? 'Scoring…' : s ? 'Score again' : 'Score'}
          </button>
        )}
      </div>
      {!data.mustHaves.length && (
        <Empty>
          This job has no must-haves yet.{' '}
          <Link to={`/jobs/${encodeURIComponent(data.job.id)}`} className="underline">
            Write them on the job's page
          </Link>
          .
        </Empty>
      )}
      {again.isError && <ErrorBox error={again.error} />}
      {s && !s.checkByHand && (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-gray-300">
                <th className="py-2 pr-4">Must-have</th>
                <th className="py-2 pr-4">Result</th>
                <th className="py-2">Why</th>
              </tr>
            </thead>
            <tbody>
              {s.results.map((r) => (
                <tr key={r.mustHave} className="border-b border-gray-200 align-top">
                  <td className="py-2 pr-4">{r.mustHave}</td>
                  <td className="py-2 pr-4 whitespace-nowrap">{RESULT_LABEL[r.result]}</td>
                  <td className="py-2">{r.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function Advance({ data, id }: { data: ApplicationResponse; id: string }) {
  const advance = useAdvance(id)
  const next = data.nextStage
  const current = data.application.stage?.title
  if (!next && !current) return null
  return (
    <section className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-semibold">Stage</h3>
        {current && <span>{current}</span>}
        {next && (
          <button type="button" className="ml-auto rounded border border-gray-400 px-3 py-1" disabled={advance.isPending} onClick={() => advance.mutate(next.id)}>
            {advance.isPending ? 'Moving…' : `Advance to ${next.title}`}
          </button>
        )}
      </div>
      {advance.isSuccess && <p className="text-green-700">Moved to {advance.data.stage.title} in {data.ats}.</p>}
      {advance.isError && <ErrorBox error={advance.error} />}
    </section>
  )
}

function Notes({ data, id }: { data: ApplicationResponse; id: string }) {
  const [text, setText] = useState('')
  const note = useAddNote(id)
  // One id per press of Save. A failed press keeps it, so pressing again
  // after an error never writes the note twice; a saved note gets a new one.
  const clickId = useRef(newClickId())
  return (
    <section className="space-y-2 text-sm">
      <h3 className="font-semibold">Notes</h3>
      {data.notes.length ? (
        <ul className="space-y-2">
          {data.notes.map((n) => (
            <li key={n.id}>
              <div className="text-gray-600">{formatDay(n.at)}</div>
              <p className="whitespace-pre-wrap break-words">{n.text}</p>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>No notes yet.</Empty>
      )}
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!text.trim() || note.isPending) return
          note.mutate(
            { text, clickId: clickId.current },
            {
              onSuccess: () => {
                clickId.current = newClickId()
                setText('')
              },
            },
          )
        }}
      >
        <label className="block" htmlFor="note">
          Add note
        </label>
        <textarea id="note" className="block w-full rounded border border-gray-300 p-2" rows={3} maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex items-center gap-3">
          <button type="submit" className="rounded border border-gray-400 px-3 py-1" disabled={note.isPending || !text.trim()}>
            {note.isPending ? 'Saving…' : `Save note to ${data.ats}`}
          </button>
          {note.isSuccess && !text && <span className="text-green-700">Saved to {data.ats}.</span>}
        </div>
        {note.isError && <ErrorBox error={note.error} />}
      </form>
    </section>
  )
}

function newClickId() {
  return crypto.randomUUID()
}

const LENGTHS = [30, 45, 60]

function Slots({ data, id }: { data: ApplicationResponse; id: string }) {
  const [chosen, setChosen] = useState<string[]>(data.interviewers.map((i) => i.email))
  const [minutes, setMinutes] = useState(60)
  const slots = useSuggestSlots(id)
  const nameOf = (email: string) => data.interviewers.find((i) => i.email === email)?.name || email
  const result = slots.data

  return (
    <section className="space-y-2 text-sm">
      <h3 className="font-semibold">Interview slots</h3>
      {!data.interviewers.length ? (
        <Empty>This job has no hiring team in {data.ats}, so there is no one to find times for.</Empty>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!chosen.length || slots.isPending) return
            slots.mutate({ interviewers: chosen, minutes })
          }}
        >
          <fieldset>
            <legend className="mb-1">Interviewers</legend>
            {data.interviewers.map((i) => (
              <label key={i.email} className="flex items-center gap-2 py-1">
                <input
                  type="checkbox"
                  checked={chosen.includes(i.email)}
                  onChange={(e) => setChosen(e.target.checked ? [...chosen, i.email] : chosen.filter((x) => x !== i.email))}
                />
                {i.name}
                {i.role && <span className="text-gray-600">{i.role}</span>}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2">
              Length
              <select className="rounded border border-gray-300 p-1" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                {LENGTHS.map((m) => (
                  <option key={m} value={m}>
                    {m} minutes
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="rounded border border-gray-400 px-3 py-1" disabled={slots.isPending || !chosen.length}>
              {slots.isPending ? 'Looking…' : 'Suggest slots'}
            </button>
          </div>
        </form>
      )}
      {slots.isError && <ErrorBox error={slots.error} />}
      {result && result.unreadable.length > 0 && (
        <div role="alert" className="rounded border border-amber-300 bg-amber-50 p-3">
          Couldn't read the calendar of {result.unreadable.map(nameOf).join(', ')}. The times below leave them out.
        </div>
      )}
      {result &&
        (result.slots.length ? (
          <ul className="list-disc pl-5">
            {result.slots.map((s) => (
              <li key={s.start}>{formatSlot(s.start, s.end, result.timeZone)}</li>
            ))}
          </ul>
        ) : (
          <Empty>No time in the next 5 working days when everyone chosen is free.</Empty>
        ))}
    </section>
  )
}
