// Today: meetings in the next 7 days, deals going cold, and people to add to HubSpot.
import { AddContactButton } from '@/components/AddContactButton'
import { Empty, ErrorBox, formatDay, formatTime, Loading, Problems } from '@/components/states'
import { useToday } from '@/lib/hooks'

export function Today() {
  const today = useToday()
  if (today.isPending) return <Loading />
  if (today.isError) return <ErrorBox error={today.error} onRetry={() => today.refetch()} />
  const data = today.data

  return (
    <div className="space-y-8">
      <Problems meta={data} />

      <section>
        <h2 className="mb-2 text-lg font-semibold">Meetings in the next 7 days</h2>
        {!data.connected.calendar ? (
          <Empty>Connect Google Calendar to see your meetings.</Empty>
        ) : data.meetings.length === 0 ? (
          <Empty>No meetings in the next 7 days.</Empty>
        ) : (
          <ul className="space-y-1">
            {data.meetings.map((m) => (
              <li key={m.id} className="text-sm">
                <span className="font-medium">{formatTime(m.start)}</span> — {m.title}
                {m.with.length > 0 && <span className="text-gray-600"> · {m.with.map((w) => w.name).join(', ')}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold">Deals going cold</h2>
        {!data.connected.hubspot ? (
          <Empty>Connect HubSpot to see your deals.</Empty>
        ) : !data.coldCheck.ok ? (
          <Empty>{data.coldCheck.reason}</Empty>
        ) : data.goingCold.length === 0 ? (
          <Empty>No open deal has gone 14 days without an email or a meeting.</Empty>
        ) : (
          <ul className="space-y-1">
            {data.goingCold.map((d) => (
              <li key={d.id} className="text-sm">
                <span className="font-medium">{d.name}</span> ({d.stageLabel}) —{' '}
                {d.daysQuiet === null ? 'no email or meeting in the last 30 days' : `quiet for ${d.daysQuiet} days, last touch ${formatDay(d.lastTouch)}`}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold">People to add to HubSpot</h2>
        {!data.connected.hubspot || (!data.connected.gmail && !data.connected.calendar) ? (
          <Empty>Connect HubSpot, and Gmail or Google Calendar, to see who you talk to that isn't in HubSpot.</Empty>
        ) : data.suggested.length === 0 ? (
          <Empty>Everyone you emailed or met in the last 30 days is in HubSpot.</Empty>
        ) : (
          <ul className="divide-y divide-gray-200">
            {data.suggested.map((p) => (
              <li key={p.key} className="flex items-center justify-between gap-4 py-2 text-sm">
                <div>
                  <div className="font-medium">{p.name}</div>
                  <div className="text-gray-600">
                    {p.email}
                    {p.company ? ` · ${p.company}` : ''} · {p.why}
                  </div>
                </div>
                {p.email && <AddContactButton email={p.email} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
