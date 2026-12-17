import { NavLink, Route, Routes } from 'react-router'
import { ErrorBox } from '@/components/states'
import { useAccounts, useRefresh } from '@/lib/hooks'
import { Connections } from '@/pages/Connections'
import { Deals } from '@/pages/Deals'
import { People } from '@/pages/People'
import { Today } from '@/pages/Today'

const LINKS = [
  { to: '/', label: 'Today' },
  { to: '/people', label: 'People' },
  { to: '/deals', label: 'Deals' },
  { to: '/connections', label: 'Connections' },
]

export function App() {
  const accounts = useAccounts()
  const refresh = useRefresh()
  return (
    <div className="mx-auto max-w-5xl p-4">
      <header className="mb-6 flex flex-wrap items-center gap-4 border-b border-gray-300 pb-3">
        <h1 className="text-xl font-semibold">AI-native CRM</h1>
        <nav className="flex gap-3 text-sm">
          {LINKS.map((l) => (
            <NavLink key={l.to} to={l.to} end className={({ isActive }) => (isActive ? 'font-semibold underline' : 'underline')}>
              {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3 text-sm">
          {accounts.data?.demo && <span className="text-gray-600">Demo: sample data</span>}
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
          <Route path="/" element={<Today />} />
          <Route path="/people" element={<People />} />
          <Route path="/deals" element={<Deals />} />
          <Route path="/connections" element={<Connections />} />
          <Route path="*" element={<p className="text-sm">This page doesn't exist.</p>} />
        </Routes>
      </main>
    </div>
  )
}
