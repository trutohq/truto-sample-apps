import { ErrorNote } from '@/components/ErrorNote'
import type { Connection } from '@/lib/api'
import { useConnect, useConnections, useRefresh, useStatus } from '@/lib/hooks'

export function Connections() {
  const status = useStatus()
  const connections = useConnections()
  const refresh = useRefresh()
  const connect = useConnect()
  const demo = status.data?.demo ?? false
  const anyConnected = connections.data?.some((c) => c.account) ?? false

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Connections</h1>
        <button
          type="button"
          onClick={() => refresh.mutate()}
          disabled={!anyConnected || refresh.isPending}
          className="min-h-11 rounded border border-gray-300 px-3 text-sm hover:bg-gray-50 disabled:opacity-50"
        >
          {refresh.isPending ? 'Reading the apps again…' : 'Read the apps again'}
        </button>
      </div>
      {demo && <p className="text-sm text-gray-600">The demo uses sample apps with made-up data. They are connected already.</p>}
      {connections.isPending && <p className="text-sm text-gray-600">Reading the connected apps…</p>}
      {connections.error && <ErrorNote error={connections.error} />}
      {refresh.error && <ErrorNote error={refresh.error} />}
      {connect.error && <ErrorNote error={connect.error} />}
      <ul className="space-y-3">
        {connections.data?.map((c) => (
          <ConnectionRow key={c.integration} connection={c} demo={demo} busy={connect.isPending} onConnect={(accountId) => connect.mutate({ integration: c.integration, accountId })} />
        ))}
      </ul>
    </div>
  )
}

function ConnectionRow({ connection, demo, busy, onConnect }: { connection: Connection; demo: boolean; busy: boolean; onConnect: (accountId?: string) => void }) {
  const { account } = connection
  const needsReconnect = account?.status === 'reconnect' || account?.error?.code === 'app_signed_out'
  const showButton = !demo && (!account || needsReconnect)
  return (
    <li className="space-y-2 rounded border border-gray-200 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">{connection.label}</h2>
          <p className="text-xs text-gray-600">{connection.description}</p>
        </div>
        {showButton && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onConnect(account?.id)}
            className="min-h-11 rounded bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {account ? `Reconnect ${connection.label}` : `Connect ${connection.label}`}
          </button>
        )}
      </div>
      {!account && <p className="text-sm text-gray-600">Not connected.</p>}
      {account?.counts && (
        <p className="text-sm">
          {Object.entries(account.counts)
            .map(([label, n]) => `${n.toLocaleString('en-US')} ${label.replace(`${connection.label} `, '')}`)
            .join(' · ')}
        </p>
      )}
      {account?.read_at && <p className="text-xs text-gray-600">Read {new Date(account.read_at).toLocaleString()}</p>}
      {account && account.truncated.length > 0 && (
        <p className="text-xs text-amber-800">Only the first 5,000 of these were read: {account.truncated.join(', ')}.</p>
      )}
      {account?.error && <ErrorNote error={Object.assign(new Error(account.error.error), { details: account.error.details || '' })} />}
    </li>
  )
}
