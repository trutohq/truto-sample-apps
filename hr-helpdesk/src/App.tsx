import { NavLink, Route, Routes } from 'react-router'
import { ConversationProvider } from '@/lib/conversation'
import { useAccounts } from '@/lib/hooks'
import { Ask } from '@/pages/Ask'
import { Connections } from '@/pages/Connections'
import { Inbox } from '@/pages/Inbox'

const LINKS = [
  { to: '/', label: 'Ask' },
  { to: '/inbox', label: 'HR inbox' },
  { to: '/connections', label: 'Connections' },
]

export function App() {
  const accounts = useAccounts()
  return (
    <div className="mx-auto max-w-3xl p-4">
      <header className="mb-6 flex flex-wrap items-center gap-4 border-b border-gray-300 pb-3">
        <h1 className="text-xl font-semibold">HR helpdesk</h1>
        <nav className="flex gap-3 text-sm">
          {LINKS.map((l) => (
            <NavLink key={l.to} to={l.to} end className={({ isActive }) => (isActive ? 'font-semibold underline' : 'underline')}>
              {l.label}
            </NavLink>
          ))}
        </nav>
        {accounts.data?.demo && <span className="ml-auto text-sm text-gray-600">Demo: sample company, canned answers.</span>}
      </header>
      <main>
        <ConversationProvider>
          <Routes>
            <Route path="/" element={<Ask />} />
            <Route path="/inbox" element={<Inbox />} />
            <Route path="/connections" element={<Connections />} />
            <Route path="*" element={<p className="text-sm">This page doesn't exist.</p>} />
          </Routes>
        </ConversationProvider>
      </main>
    </div>
  )
}
