import { NavLink, Navigate, Route, Routes } from 'react-router'
import { Ask } from '@/pages/Ask'
import { Connections } from '@/pages/Connections'

const tab = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center px-2 text-sm ${isActive ? 'font-semibold text-gray-900' : 'text-gray-600 hover:text-gray-900'}`

export function App() {
  return (
    <div className="mx-auto max-w-3xl px-4 pb-16 text-gray-900">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 py-3">
        <span className="text-sm font-semibold">AI data analyst</span>
        <nav className="flex gap-2">
          <NavLink to="/ask" className={tab}>
            Ask
          </NavLink>
          <NavLink to="/connections" className={tab}>
            Connections
          </NavLink>
        </nav>
      </header>
      <main className="pt-6">
        <Routes>
          <Route path="/" element={<Navigate to="/ask" replace />} />
          <Route path="/ask" element={<Ask />} />
          <Route path="/connections" element={<Connections />} />
          <Route path="*" element={<Navigate to="/ask" replace />} />
        </Routes>
      </main>
    </div>
  )
}
