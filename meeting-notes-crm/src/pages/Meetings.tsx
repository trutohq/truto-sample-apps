// Meetings: the past 7 days, each with its deal and where it stands.
import { Link } from 'react-router'
import { Empty, ErrorBox, Loading, Problems, formatTime } from '@/components/states'
import { useMeetings } from '@/lib/hooks'

export function Meetings() {
  const meetings = useMeetings()
  if (meetings.isPending) return <Loading />
  if (meetings.isError) return <ErrorBox error={meetings.error} onRetry={() => meetings.refetch()} />
  const { problems, connected, capped } = meetings.data
  const rows = meetings.data.meetings
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Meetings</h2>
        <p className="text-sm text-gray-600">The past 7 days</p>
      </div>
      <Problems problems={problems} />
      {connected.calendar && !rows.length && <Empty>No meetings with people outside your company in the past 7 days.</Empty>}
      {capped && <p className="text-sm text-gray-600">Your calendar is long, so the app read only the first 500 events.</p>}
      {rows.length > 0 && (
        <ul className="divide-y divide-gray-200">
          {rows.map((m) => (
            <li key={m.id} className="py-3 text-sm">
              <Link to={`/meetings/${encodeURIComponent(m.id)}`} className="block hover:bg-gray-50">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-medium underline">{m.title}</span>
                  <span className="text-gray-600">{m.status}</span>
                </div>
                <div className="text-gray-600">
                  {formatTime(m.start)} · {m.people.join(', ') || 'No one from outside'}
                </div>
                <div className="text-gray-600">{m.deal ? `${connected.crm}: ${m.deal.name}` : connected.crm ? 'No deal found' : ''}</div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
