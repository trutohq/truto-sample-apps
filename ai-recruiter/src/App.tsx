import { NavLink, Route, Routes } from 'react-router'
import { useAccounts } from '@/lib/hooks'
import { Applicant } from '@/pages/Applicant'
import { Applicants } from '@/pages/Applicants'
import { Connections } from '@/pages/Connections'
import { Jobs } from '@/pages/Jobs'

const LINKS = [
  { to: '/', label: 'Jobs' },
  { to: '/connections', label: 'Connections' },
]

export function App() {
  const accounts = useAccounts()
  return (
    <div className="mx-auto max-w-5xl p-4">
      <header className="mb-6 flex flex-wrap items-center gap-4 border-b border-gray-300 pb-3">
        <h1 className="text-xl font-semibold">AI recruiter</h1>
        <nav className="flex gap-3 text-sm">
          {LINKS.map((l) => (
            <NavLink key={l.to} to={l.to} end className={({ isActive }) => (isActive ? 'font-semibold underline' : 'underline')}>
              {l.label}
            </NavLink>
          ))}
        </nav>
        {accounts.data?.demo && <span className="ml-auto text-sm text-gray-600">Demo: sample data</span>}
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Jobs />} />
          <Route path="/jobs/:jobId" element={<Applicants />} />
          <Route path="/applications/:applicationId" element={<Applicant />} />
          <Route path="/connections" element={<Connections />} />
          <Route path="*" element={<p className="text-sm">This page doesn't exist.</p>} />
        </Routes>
      </main>
    </div>
  )
}
