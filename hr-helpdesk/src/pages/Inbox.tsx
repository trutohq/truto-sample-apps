// HR inbox: the questions the helpdesk sent to HR, newest first.
// On a phone each item is a block; from the sm breakpoint up, a table.
import { Empty, ErrorBox, formatTime, Loading } from '@/components/states'
import { useInbox } from '@/lib/hooks'

export function Inbox() {
  const inbox = useInbox()
  if (inbox.isPending) return <Loading />
  if (inbox.isError) return <ErrorBox error={inbox.error} onRetry={() => inbox.refetch()} />
  const items = inbox.data.items
  if (!items.length) return <Empty>Nothing for HR yet.</Empty>
  return (
    <>
      <ul className="divide-y divide-gray-200 text-sm sm:hidden">
        {items.map((item) => (
          <li key={item.id} className="space-y-1 py-3">
            <div className="flex flex-wrap justify-between gap-x-3 text-gray-600">
              <span className="font-medium text-gray-900">{item.reason}</span>
              <span>{formatTime(item.at)}</span>
            </div>
            <div>{item.employeeName}</div>
            <p className="whitespace-pre-wrap wrap-anywhere">{item.question}</p>
          </li>
        ))}
      </ul>
      <table className="hidden w-full text-left text-sm sm:table">
        <thead>
          <tr className="border-b border-gray-300">
            <th className="py-2 pr-4 font-medium whitespace-nowrap">When</th>
            <th className="py-2 pr-4 font-medium whitespace-nowrap">Who</th>
            <th className="py-2 pr-4 font-medium">Question</th>
            <th className="py-2 font-medium whitespace-nowrap">Why it's here</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} className="border-b border-gray-200 align-top">
              <td className="py-2 pr-4 whitespace-nowrap">{formatTime(item.at)}</td>
              <td className="py-2 pr-4">{item.employeeName}</td>
              <td className="py-2 pr-4 whitespace-pre-wrap wrap-anywhere">{item.question}</td>
              <td className="py-2 whitespace-nowrap">{item.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
