// Connections: connect, reconnect or disconnect BambooHR and Google Drive.
import { useState } from 'react'
import { ErrorBox, Loading } from '@/components/states'
import { useAccounts, useConnect, useDisconnect } from '@/lib/hooks'
import type { AppStatus } from '@/lib/types'

export function Connections() {
  const accounts = useAccounts()
  if (accounts.isPending) return <Loading />
  if (accounts.isError) return <ErrorBox error={accounts.error} onRetry={() => accounts.refetch()} />
  return (
    <ul className="divide-y divide-gray-200">
      {accounts.data.apps.map((a) => (
        <AppRow key={a.key} app={a} />
      ))}
    </ul>
  )
}

function AppRow({ app }: { app: AppStatus }) {
  const connect = useConnect()
  const disconnect = useDisconnect()
  const [confirming, setConfirming] = useState(false)
  const busy = connect.isPending || disconnect.isPending
  const status = !app.account ? 'Not connected' : app.account.status === 'connected' ? 'Connected' : 'Needs reconnecting'
  const button = 'rounded border border-gray-400 px-3 py-1'
  return (
    <li className="space-y-2 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="font-medium">{app.label}</div>
          <div className="text-gray-600">
            {app.description} · {status}
          </div>
        </div>
        <div className="flex gap-2">
          {!app.account && (
            <button type="button" className={button} disabled={busy} onClick={() => connect.mutate({ integration: app.integration, label: app.label })}>
              {connect.isPending ? 'Connecting…' : 'Connect'}
            </button>
          )}
          {app.account && (
            <>
              <button
                type="button"
                className={button}
                disabled={busy}
                onClick={() => connect.mutate({ integration: app.integration, label: app.label, accountId: app.account!.id })}
              >
                {connect.isPending ? 'Connecting…' : 'Reconnect'}
              </button>
              <button type="button" className={button} disabled={busy || confirming} onClick={() => setConfirming(true)}>
                {disconnect.isPending ? 'Disconnecting…' : 'Disconnect'}
              </button>
            </>
          )}
        </div>
      </div>
      {confirming && app.account && (
        <div role="group" aria-label={`Disconnect ${app.label}`} className="flex flex-wrap items-center gap-3 rounded border border-gray-300 p-3">
          <span>Disconnect {app.label}? The helpdesk stops reading it.</span>
          <button
            type="button"
            className="rounded border border-red-600 px-3 py-1 text-red-700"
            onClick={() => {
              setConfirming(false)
              disconnect.mutate(app.account!.id)
            }}
          >
            Disconnect
          </button>
          <button type="button" className="underline" onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      )}
      {connect.isError && <ErrorBox error={connect.error} />}
      {disconnect.isError && <ErrorBox error={disconnect.error} />}
    </li>
  )
}
