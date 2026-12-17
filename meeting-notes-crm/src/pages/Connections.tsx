// Connections: connect, reconnect or disconnect Google Calendar, HubSpot and Salesforce.
import { ErrorBox, Loading } from '@/components/states'
import { useAccounts, useConnect, useDisconnect } from '@/lib/hooks'
import type { AppStatus } from '@/lib/types'

export function Connections() {
  const accounts = useAccounts()
  if (accounts.isPending) return <Loading />
  if (accounts.isError) return <ErrorBox error={accounts.error} onRetry={() => accounts.refetch()} />
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">Connections</h2>
      <ul className="divide-y divide-gray-200">
        {accounts.data.apps.map((a) => (
          <AppRow key={a.key} app={a} crmInUse={accounts.data.apps.find((x) => x.key === accounts.data.crmInUse) || null} />
        ))}
      </ul>
      {!accounts.data.aiReady && <p className="text-sm text-gray-600">Add ANTHROPIC_API_KEY to .env to write summaries.</p>}
    </div>
  )
}

function AppRow({ app, crmInUse }: { app: AppStatus; crmInUse: AppStatus | null }) {
  const connect = useConnect()
  const disconnect = useDisconnect()
  const busy = connect.isPending || disconnect.isPending
  const isCrm = app.key !== 'calendar'
  // The app uses one CRM at a time: the other one waits until it is disconnected.
  const otherCrm = isCrm && crmInUse && crmInUse.key !== app.key ? crmInUse : null
  const status = !app.account
    ? otherCrm
      ? `Not connected · the app uses ${otherCrm.label}`
      : 'Not connected'
    : app.account.status === 'connected'
      ? isCrm && crmInUse?.key === app.key
        ? 'Connected · in use'
        : 'Connected'
      : 'Needs reconnecting'
  return (
    <li className="py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="font-medium">{app.label}</div>
          <div className="text-gray-600">
            {app.description} · {status}
          </div>
        </div>
        <div className="flex gap-2">
          {!app.account && !otherCrm && (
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
          {app.account && (
            <button
              type="button"
              className="rounded border border-gray-400 px-3 py-1"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`Disconnect ${app.label}? The app forgets the transcripts and summaries it kept for it.`)) disconnect.mutate(app.account!.id)
              }}
            >
              {disconnect.isPending ? 'Disconnecting…' : 'Disconnect'}
            </button>
          )}
        </div>
      </div>
      {connect.isError && <ErrorBox error={connect.error} />}
      {disconnect.isError && <ErrorBox error={disconnect.error} />}
    </li>
  )
}
