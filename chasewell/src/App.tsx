import * as React from 'react'
import { Route, Routes, useLocation } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import Lenis from 'lenis'
import { Shell } from '@/components/shell'
import { Agent } from '@/pages/Agent'
import { Collections } from '@/pages/Collections'
import { Connections } from '@/pages/Connections'
import { Overview } from '@/pages/Overview'

// Smooth scrolling on the page body only; tables and the side panel opt out with data-lenis-prevent.
function useLenis() {
  React.useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const lenis = new Lenis({ autoRaf: true, lerp: 0.12 })
    return () => lenis.destroy()
  }, [])
}

export function App() {
  useLenis()
  const location = useLocation()
  React.useEffect(() => {
    window.scrollTo(0, 0)
  }, [location.pathname])
  return (
    <Shell>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
        >
          <Routes location={location}>
            <Route path="/" element={<Overview />} />
            <Route path="/collections" element={<Collections />} />
            <Route path="/agent" element={<Agent />} />
            <Route path="/connections" element={<Connections />} />
            <Route path="*" element={<Overview />} />
          </Routes>
        </motion.div>
      </AnimatePresence>
    </Shell>
  )
}
