import { NavLink, Route, Routes } from 'react-router'
import { useAccounts } from '@/lib/hooks'
import { Connections } from '@/pages/Connections'
import { Meeting } from '@/pages/Meeting'
import { Meetings } from '@/pages/Meetings'

const LINKS = [
  { to: '/', label: 'Meetings' },
  { to: '/connections', label: 'Connections' },
]

export function App() {
  const accounts = useAccounts()
  return (
    <div className="mx-auto max-w-5xl p-4">
      <header className="mb-6 border-b border-gray-300 pb-3">
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="text-xl font-semibold">Meeting notes to CRM</h1>
          <nav className="flex gap-3 text-sm">
            {LINKS.map((l) => (
              <NavLink key={l.to} to={l.to} end className={({ isActive }) => (isActive ? 'font-semibold underline' : 'underline')}>
                {l.label}
              </NavLink>
            ))}
          </nav>
        </div>
        {accounts.data?.demo && <p className="mt-2 text-sm text-gray-600">Demo: sample data, nothing is written to a real app.</p>}
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Meetings />} />
          <Route path="/meetings/:id" element={<Meeting />} />
          <Route path="/connections" element={<Connections />} />
          <Route path="*" element={<p className="text-sm">This page doesn't exist.</p>} />
        </Routes>
      </main>
    </div>
  )
}
