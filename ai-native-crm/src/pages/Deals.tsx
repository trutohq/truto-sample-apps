// Deals: each deal's stage, last touch and next meeting, and whether it is going cold.
import { useState } from 'react'
import { NoteForm } from '@/components/NoteForm'
import { Empty, ErrorBox, formatDay, formatTime, Loading, Problems } from '@/components/states'
import { useChangeStage, useDeals } from '@/lib/hooks'
import type { Deal } from '@/lib/types'

export function Deals() {
  const deals = useDeals()
  if (deals.isPending) return <Loading />
  if (deals.isError) return <ErrorBox error={deals.error} onRetry={() => deals.refetch()} />
  const data = deals.data

  return (
    <div className="space-y-4">
      <Problems meta={data} />
      {!data.coldCheck.ok && data.connected.hubspot && <Empty>{data.coldCheck.reason}</Empty>}
      {!data.pipelinesRead && data.connected.hubspot && (
        <Empty>The app couldn't read HubSpot's deal stages, so stages can't be changed here. Press Refresh to try again.</Empty>
      )}
      {/* HubSpot not read: the banner above says why and links to Connections. */}
      {!data.connected.hubspot ? null : data.deals.length === 0 ? (
        <Empty>No deals in HubSpot yet.</Empty>
      ) : (
        <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-gray-300">
              <th className="py-2 pr-4">Deal</th>
              <th className="py-2 pr-4">Stage</th>
              <th className="py-2 pr-4">Amount</th>
              <th className="py-2 pr-4">Last touch</th>
              <th className="py-2 pr-4">Next meeting</th>
              <th className="py-2">Note</th>
            </tr>
          </thead>
          <tbody>
            {data.deals.map((d) => (
              <DealRow key={d.id} deal={d} canChangeStage={data.pipelinesRead} />
            ))}
          </tbody>
        </table>
        </div>
      )}
    </div>
  )
}

const money = (amount: number | null) => (amount === null ? '—' : amount.toLocaleString('en-GB'))
const quiet = (days: number | null) => (days === null || days === 0 ? 'today' : days === 1 ? '1 day ago' : `${days} days ago`)

function DealRow({ deal: d, canChangeStage }: { deal: Deal; canChangeStage: boolean }) {
  const change = useChangeStage()
  const [stage, setStage] = useState(d.stage || '')
  return (
    <tr className="border-b border-gray-200 align-top">
      <td className="py-2 pr-4">
        <div className="font-medium">{d.name}</div>
        <div className="text-gray-600">{[d.company, ...d.contacts].filter(Boolean).join(' · ')}</div>
        {d.goingCold && <div className="font-medium text-amber-700">Going cold</div>}
      </td>
      <td className="py-2 pr-4">
        {canChangeStage && d.stages ? (
          <>
            <label className="sr-only" htmlFor={`stage-${d.id}`}>
              Stage of {d.name}
            </label>
            <select
              id={`stage-${d.id}`}
              className="rounded border border-gray-300 p-1"
              value={change.isPending ? stage : d.stage || ''}
              disabled={change.isPending}
              onChange={(e) => {
                setStage(e.target.value)
                change.mutate({ dealId: d.id, stage: e.target.value })
              }}
            >
              {!d.stage && <option value="">No stage</option>}
              {d.stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            {change.isError && <ErrorBox error={change.error} />}
          </>
        ) : (
          d.stageLabel
        )}
      </td>
      <td className="py-2 pr-4">{money(d.amount)}</td>
      <td className="py-2 pr-4">
        {d.lastTouch ? `${formatDay(d.lastTouch)} (${quiet(d.daysQuiet)})` : 'None in 30 days'}
      </td>
      <td className="py-2 pr-4">{d.nextMeeting ? `${formatTime(d.nextMeeting.start)} · ${d.nextMeeting.title}` : '—'}</td>
      <td className="py-2">
        <NoteForm target="deal" id={d.id} label={d.name} />
      </td>
    </tr>
  )
}
