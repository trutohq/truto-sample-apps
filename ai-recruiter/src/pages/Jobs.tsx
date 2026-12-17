// Jobs: the open jobs in the connected ATS.
import { Link } from 'react-router'
import { Empty, ErrorBox, Loading } from '@/components/states'
import { useJobs } from '@/lib/hooks'

export function Jobs() {
  const jobs = useJobs()
  if (jobs.isPending) return <Loading />
  if (jobs.isError) return <ErrorBox error={jobs.error} onRetry={() => jobs.refetch()} />
  if (!jobs.data.jobs.length) return <Empty>No open jobs in {jobs.data.ats}.</Empty>
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold">Open jobs in {jobs.data.ats}</h2>
      <ul className="divide-y divide-gray-200 text-sm">
        {jobs.data.jobs.map((j) => (
          <li key={j.id} className="py-2">
            <Link to={`/jobs/${encodeURIComponent(j.id)}`} className="underline">
              {j.title}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
