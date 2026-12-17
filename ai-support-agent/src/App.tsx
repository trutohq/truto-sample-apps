import { NavLink, Route, Routes } from 'react-router'
import { ErrorBox } from '@/components/states'
import { useAccounts, useRefresh } from '@/lib/hooks'
import { Connections } from '@/pages/Connections'
import { Inbox } from '@/pages/Inbox'
import { Ticket } from '@/pages/Ticket'

const LINKS = [
  { to: '/', label: 'Inbox' },
  { to: '/connections', label: 'Connections' },
]

export function App() {
  const accounts = useAccounts()
  const refresh = useRefresh()
  return (
    <div className="mx-auto max-w-6xl p-4">
      {/* On a phone: the title and Refresh on one row, the pages and the demo label under them. */}
      <header className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-gray-300 pb-3">
        <h1 className="text-xl font-semibold">AI support agent</h1>
        <div className="order-last flex w-full items-center gap-3 text-sm sm:order-none sm:w-auto sm:flex-1">
          <nav className="flex gap-3">
            {LINKS.map((l) => (
              <NavLink key={l.to} to={l.to} end className={({ isActive }) => (isActive ? 'font-semibold underline' : 'underline')}>
                {l.label}
              </NavLink>
            ))}
          </nav>
          {accounts.data?.demo && <span className="ml-auto text-gray-600">Demo: sample data</span>}
        </div>
        <div className="ml-auto flex items-center text-sm sm:ml-0">
          <button type="button" className="rounded border border-gray-400 px-3 py-1" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
            {refresh.isPending ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>
      {refresh.isError && (
        <div className="mb-4">
          <ErrorBox error={refresh.error} onRetry={() => refresh.mutate()} />
        </div>
      )}
      <main>
        <Routes>
          <Route path="/" element={<Inbox />} />
          <Route path="/tickets/:app/:id" element={<Ticket />} />
          <Route path="/connections" element={<Connections />} />
          <Route path="*" element={<p className="text-sm">This page doesn't exist.</p>} />
        </Routes>
      </main>
    </div>
  )
}
