// Applicants for a job: its must-haves, "Score applicants", and the applicants ranked best first.
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { Empty, ErrorBox, formatDay, Loading, RECOMMENDATION_LABEL } from '@/components/states'
import { useJob, useSaveMustHaves, useScoreJob } from '@/lib/hooks'
import type { ApplicantRow, JobResponse } from '@/lib/types'

export function Applicants() {
  const { jobId = '' } = useParams()
  const job = useJob(jobId)
  if (job.isPending) return <Loading />
  if (job.isError) return <ErrorBox error={job.error} onRetry={() => job.refetch()} />
  const data = job.data
  return (
    <div className="space-y-6">
      <div>
        <Link to="/" className="text-sm underline">
          Jobs
        </Link>
        <h2 className="text-lg font-semibold">{data.job.title}</h2>
      </div>
      <MustHaves key={data.mustHaves.join('\n')} jobId={jobId} saved={data.mustHaves} />
      <Ranked data={data} jobId={jobId} />
    </div>
  )
}

function MustHaves({ jobId, saved }: { jobId: string; saved: string[] }) {
  const [editing, setEditing] = useState(saved.length === 0)
  const [text, setText] = useState(saved.join('\n'))
  const save = useSaveMustHaves(jobId)
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)

  if (!editing) {
    return (
      <section className="space-y-2 text-sm">
        <h3 className="font-semibold">Must-haves</h3>
        <ul className="list-disc pl-5">
          {saved.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
        <button type="button" className="underline" onClick={() => setEditing(true)}>
          Edit must-haves
        </button>
      </section>
    )
  }
  return (
    <form
      className="space-y-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault()
        if (!lines.length || save.isPending) return
        save.mutate(lines, { onSuccess: () => setEditing(false) })
      }}
    >
      <label className="block font-semibold" htmlFor="must-haves">
        Must-haves, one per line
      </label>
      <textarea id="must-haves" className="block w-full rounded border border-gray-300 p-2" rows={5} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex items-center gap-3">
        <button type="submit" className="rounded border border-gray-400 px-3 py-1" disabled={save.isPending || !lines.length}>
          {save.isPending ? 'Saving…' : 'Save must-haves'}
        </button>
        {saved.length > 0 && (
          <button type="button" className="underline" onClick={() => setEditing(false)}>
            Cancel
          </button>
        )}
      </div>
      {save.isError && <ErrorBox error={save.error} />}
    </form>
  )
}

function Ranked({ data, jobId }: { data: JobResponse; jobId: string }) {
  const score = useScoreJob(jobId)
  const unscored = data.applicants.filter((a) => !a.score).length
  if (!data.applicants.length) return <Empty>No active applicants for this job yet.</Empty>
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <h3 className="font-semibold">
          {data.applicants.length} applicant{data.applicants.length === 1 ? '' : 's'}
        </h3>
        <span className="text-gray-600">Scores by {data.scorer}</span>
        <button
          type="button"
          className="ml-auto rounded border border-gray-400 px-3 py-1"
          disabled={score.isPending || !data.mustHaves.length || unscored === 0}
          onClick={() => score.mutate()}
        >
          {score.isPending ? 'Scoring…' : unscored ? `Score ${unscored} applicant${unscored === 1 ? '' : 's'}` : 'All scored'}
        </button>
      </div>
      {data.more && <Empty>This job has more applicants than the app reads at once. The list shows the first {data.applicants.length}.</Empty>}
      {score.isError && <ErrorBox error={score.error} onRetry={() => score.mutate()} />}
      {score.data && score.data.remaining > 0 && <Empty>{score.data.remaining} still to score: press Score again.</Empty>}
      {score.data && score.data.failed.length > 0 && (
        <div role="alert" className="rounded border border-amber-300 bg-amber-50 p-3 text-sm">
          <p>Not scored:</p>
          <ul className="list-disc pl-5">
            {score.data.failed.map((f) => (
              <li key={f.id}>
                {f.name}: {f.error}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-gray-300">
              <th className="py-2 pr-4">Applicant</th>
              <th className="py-2 pr-4">Score</th>
              <th className="py-2 pr-4">Suggests</th>
              <th className="py-2 pr-4">Must-haves</th>
              <th className="hidden py-2 pr-4 sm:table-cell">Stage</th>
              <th className="hidden py-2 sm:table-cell">Applied</th>
            </tr>
          </thead>
          <tbody>
            {data.applicants.map((a) => (
              <Row key={a.id} applicant={a} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Row({ applicant: a }: { applicant: ApplicantRow }) {
  const s = a.score
  const counts = s
    ? (
        [
          [s.met, 'met'],
          [s.partly, 'partly'],
          [s.notMet, 'not met'],
          [s.noEvidence, 'not shown'],
        ] as const
      ).filter(([n]) => n)
    : []
  const unscorable = s?.score === null
  return (
    <tr className="border-b border-gray-200 align-top">
      <td className="py-2 pr-4">
        <Link to={`/applications/${encodeURIComponent(a.id)}`} className="underline">
          {a.name}
        </Link>
      </td>
      <td className="py-2 pr-4">{!s ? 'Not scored' : s.checkByHand ? 'Check by hand' : unscorable ? 'Not enough to score' : `${s.score}/10`}</td>
      <td className="py-2 pr-4">{s && !unscorable ? RECOMMENDATION_LABEL[s.recommendation] : '—'}</td>
      <td className="py-2 pr-4">
        {counts.length && !s?.checkByHand
          ? counts.map(([n, label], i) => (
              // One count per line on a phone; one line on wider screens.
              <span key={label} className="block whitespace-nowrap sm:inline">
                {i > 0 && <span className="hidden sm:inline"> · </span>}
                {n} {label}
              </span>
            ))
          : '—'}
      </td>
      <td className="hidden py-2 pr-4 sm:table-cell">{a.stage || '—'}</td>
      <td className="hidden py-2 sm:table-cell">{formatDay(a.appliedAt)}</td>
    </tr>
  )
}
