// Activity: the writes waiting for a confirm (from the chat and from Slack),
// and a log of what the teammate read and did. A Slack reply links to
// /activity#<id>, which scrolls to that write.
import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { PendingAction } from '@/components/PendingAction'
import { Empty, ErrorBox, formatTime, Loading } from '@/components/states'
import { useActivity } from '@/lib/hooks'

const RESULT = { read: 'Read', waiting: 'Waiting for confirm', done: 'Done', failed: 'Failed', cancelled: 'Cancelled' } as const

export function Activity() {
  const activity = useActivity()
  const { hash } = useLocation()
  const ready = activity.isSuccess
  useEffect(() => {
    if (ready && hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView?.()
  }, [ready, hash])

  if (activity.isPending) return <Loading />
  if (activity.isError) return <ErrorBox error={activity.error} onRetry={() => activity.refetch()} />
  const { pending, activity: log } = activity.data
  return (
    <div className="space-y-6">
      <section aria-labelledby="waiting" className="space-y-2">
        <h2 id="waiting" className="font-semibold">
          Waiting for your confirm
        </h2>
        {pending.length === 0 ? <Empty>Nothing is waiting.</Empty> : pending.map((a) => <PendingAction key={a.id} action={a} />)}
      </section>
      <section aria-labelledby="log" className="space-y-2">
        <h2 id="log" className="font-semibold">
          What the teammate read and did
        </h2>
        {log.length === 0 ? (
          <Empty>Nothing yet.</Empty>
        ) : (
          // The table never makes the page wider than a phone; it scrolls on its own.
          <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-gray-300">
                <th className="py-1 pr-3 font-medium">Time</th>
                <th className="py-1 pr-3 font-medium">Where</th>
                <th className="py-1 pr-3 font-medium">App</th>
                <th className="py-1 pr-3 font-medium">What</th>
                <th className="py-1 font-medium">Result</th>
              </tr>
            </thead>
            <tbody>
              {log.map((e) => (
                <tr key={e.id} className="border-b border-gray-200 align-top">
                  <td className="py-1 pr-3 whitespace-nowrap">{formatTime(e.at)}</td>
                  <td className="py-1 pr-3">{e.where}</td>
                  <td className="py-1 pr-3">{e.app}</td>
                  <td className="py-1 pr-3 break-words">{e.what}</td>
                  <td className="py-1">
                    {RESULT[e.result]}
                    {e.detail && <div className="break-words text-gray-600">{e.detail}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>
    </div>
  )
}
