// Connections: connect, reconnect or disconnect Slack, Jira, Linear and
// Google Drive, and where the teammate listens in Slack.
import { useState } from 'react'
import { ErrorBox, Loading } from '@/components/states'
import { useAccounts, useActivity, useConnect, useDisconnect, useResumeListening } from '@/lib/hooks'
import type { AppStatus, SlackStatus } from '@/lib/types'

export function Connections() {
  const accounts = useAccounts()
  if (accounts.isPending) return <Loading />
  if (accounts.isError) return <ErrorBox error={accounts.error} onRetry={() => accounts.refetch()} />
  const { apps, slack, tracker, brain } = accounts.data
  const slackConnected = apps.find((a) => a.key === 'slack')?.account?.status === 'connected'
  return (
    <div className="space-y-4 text-sm">
      <ul className="divide-y divide-gray-200">
        {apps.map((a) => (
          <AppRow key={a.key} app={a} slack={a.key === 'slack' && slackConnected ? slack : null} />
        ))}
      </ul>
      <p className="text-gray-600">
        {tracker ? `Bugs are filed in ${tracker}.` : 'Connect Jira or Linear to read and file issues.'}{' '}
        {brain === 'claude' ? 'Claude answers.' : 'Without an AI key the teammate answers only the four examples.'}
      </p>
    </div>
  )
}

function SlackLine({ slack }: { slack: SlackStatus }) {
  const resume = useResumeListening()
  return (
    <div className="mt-2 space-y-1">
      <p role={slack.state === 'stopped' || slack.state === 'limited' ? 'alert' : undefined}>{slack.sentence}</p>
      {slack.problem && <p>{slack.problem}</p>}
      {slack.channels.filter((c) => c.problem).map((c) => <p key={c.name}>{c.problem}</p>)}
      {slack.state === 'stopped' && (
        <button type="button" className="rounded border border-gray-400 px-3 py-1" disabled={resume.isPending} onClick={() => resume.mutate()}>
          {resume.isPending ? 'Starting…' : 'Start listening again'}
        </button>
      )}
      {resume.isError && <ErrorBox error={resume.error} />}
    </div>
  )
}

function AppRow({ app, slack }: { app: AppStatus; slack: SlackStatus | null }) {
  const connect = useConnect()
  const disconnect = useDisconnect()
  const [asking, setAsking] = useState(false)
  const waiting = (useActivity().data?.pending || []).filter((a) => a.target.app === app.label).length
  const busy = connect.isPending || disconnect.isPending
  const status = !app.account ? 'Not connected' : app.account.status === 'connected' ? 'Connected' : 'Reconnect needed'
  return (
    <li className="py-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="font-medium">{app.label}</div>
          <div className="text-gray-600">
            {app.description} · {status}
          </div>
        </div>
        <div className="flex gap-2">
          {!app.account && (
            <button type="button" className="rounded border border-gray-400 px-3 py-1" disabled={busy} onClick={() => connect.mutate({ integration: app.integration })}>
              {connect.isPending ? 'Connecting…' : 'Connect'}
            </button>
          )}
          {app.account?.status === 'reconnect' && (
            <button
              type="button"
              className="rounded border border-gray-400 px-3 py-1"
              disabled={busy}
              onClick={() => connect.mutate({ integration: app.integration, accountId: app.account!.id })}
            >
              {connect.isPending ? 'Connecting…' : 'Reconnect'}
            </button>
          )}
          {app.account && !asking && (
            <button type="button" className="rounded border border-gray-400 px-3 py-1" disabled={busy} onClick={() => setAsking(true)}>
              {disconnect.isPending ? 'Disconnecting…' : 'Disconnect'}
            </button>
          )}
        </div>
      </div>
      {asking && app.account && (
        <div role="dialog" aria-label={`Disconnect ${app.label}`} className="mt-2 rounded border border-gray-400 p-3">
          <p>
            Disconnect {app.label}? The teammate stops reading and writing it.
            {waiting > 0 && ` ${waiting === 1 ? '1 write waits' : `${waiting} writes wait`} for a confirm there; disconnecting cancels ${waiting === 1 ? 'it' : 'them'}.`}
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className="rounded border border-gray-700 px-3 py-1 font-medium"
              onClick={() => {
                setAsking(false)
                disconnect.mutate(app.account!.id)
              }}
            >
              Disconnect
            </button>
            <button type="button" className="rounded border border-gray-400 px-3 py-1" onClick={() => setAsking(false)}>
              Keep it
            </button>
          </div>
        </div>
      )}
      {slack && <SlackLine slack={slack} />}
      {connect.isError && <ErrorBox error={connect.error} />}
      {disconnect.isError && <ErrorBox error={disconnect.error} />}
    </li>
  )
}
