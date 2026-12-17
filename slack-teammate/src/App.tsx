import { useEffect } from 'react'
import { NavLink, Route, Routes } from 'react-router'
import { useAccounts, useActivity } from '@/lib/hooks'
import { Activity } from '@/pages/Activity'
import { Chat } from '@/pages/Chat'
import { Connections } from '@/pages/Connections'

const LINKS = [
  { to: '/', label: 'Chat' },
  { to: '/connections', label: 'Connections' },
  { to: '/activity', label: 'Activity' },
]

export function App() {
  const accounts = useAccounts()
  const waiting = useActivity().data?.pending.length ?? 0
  const count = waiting > 0 ? ` (${waiting} waiting)` : ''
  useEffect(() => {
    document.title = `Slack teammate${count}`
  }, [count])
  return (
    <div className="mx-auto max-w-4xl p-4">
      <header className="mb-6 flex flex-wrap items-center gap-4 border-b border-gray-300 pb-3">
        <h1 className="text-xl font-semibold">Slack teammate</h1>
        <nav className="flex gap-3 text-sm">
          {LINKS.map((l) => (
            <NavLink key={l.to} to={l.to} end className={({ isActive }) => (isActive ? 'font-semibold underline' : 'underline')}>
              {l.label}
              {l.to === '/activity' && count}
            </NavLink>
          ))}
        </nav>
        {accounts.data?.demo && <span className="ml-auto text-sm text-gray-600">Demo: sample data</span>}
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Chat />} />
          <Route path="/connections" element={<Connections />} />
          <Route path="/activity" element={<Activity />} />
          <Route path="*" element={<p className="text-sm">This page doesn't exist.</p>} />
        </Routes>
      </main>
    </div>
  )
}
