import * as React from 'react'
import { Route, Routes, useLocation } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { Shell } from '@/components/shell'
import { Agent } from '@/pages/Agent'
import { Collections } from '@/pages/Collections'
import { Connections } from '@/pages/Connections'
import { NotFound } from '@/pages/NotFound'
import { Overview } from '@/pages/Overview'

// Loaded on first visit: it carries the whole prompt and a Markdown renderer.
const MakeThisForYourself = React.lazy(() => import('@/pages/MakeThisForYourself').then((m) => ({ default: m.MakeThisForYourself })))

export function App() {
  const location = useLocation()
  React.useEffect(() => {
    window.scrollTo(0, 0)
  }, [location.pathname])
  return (
    <Shell>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -2 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
        >
          <Routes location={location}>
            <Route path="/" element={<Overview />} />
            <Route path="/collections" element={<Collections />} />
            <Route path="/agent" element={<Agent />} />
            <Route path="/connections" element={<Connections />} />
            <Route
              path="/make-this-for-yourself"
              element={
                <React.Suspense fallback={null}>
                  <MakeThisForYourself />
                </React.Suspense>
              }
            />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </motion.div>
      </AnimatePresence>
    </Shell>
  )
}
