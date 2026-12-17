// HR inbox: the questions the helpdesk sent to HR, newest first.
import { Empty, ErrorBox, formatTime, Loading } from '@/components/states'
import { useInbox } from '@/lib/hooks'

export function Inbox() {
  const inbox = useInbox()
  if (inbox.isPending) return <Loading />
  if (inbox.isError) return <ErrorBox error={inbox.error} onRetry={() => inbox.refetch()} />
  if (!inbox.data.items.length) return <Empty>Nothing for HR yet.</Empty>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-gray-300">
            <th className="py-2 pr-4 font-medium">When</th>
            <th className="py-2 pr-4 font-medium">Who</th>
            <th className="py-2 pr-4 font-medium">Question</th>
            <th className="py-2 font-medium">Why it's here</th>
          </tr>
        </thead>
        <tbody>
          {inbox.data.items.map((item) => (
            <tr key={item.id} className="border-b border-gray-200 align-top">
              <td className="py-2 pr-4 whitespace-nowrap">{formatTime(item.at)}</td>
              <td className="py-2 pr-4">{item.employeeName}</td>
              <td className="py-2 pr-4 whitespace-pre-wrap">{item.question}</td>
              <td className="py-2">{item.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
