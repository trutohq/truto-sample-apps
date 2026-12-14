import { Bot, Hammer, LayoutGrid, Plug, Users } from 'lucide-react'

// The four pages, and the /api routes behind each, for Under the hood: the
// drawer shows the newest request of each route, also when the page's data
// came from the cache.
export const NAV = [
  { to: '/', label: 'Overview', icon: LayoutGrid, shortcut: 'goOverview', routes: ['GET /api/collections', 'POST /api/customers/:id/reminders'] },
  { to: '/collections', label: 'Collections', icon: Users, shortcut: 'goCollections', routes: ['GET /api/collections', 'POST /api/customers/:id/reminders'] },
  { to: '/agent', label: 'AI agent', icon: Bot, shortcut: 'goAgent', routes: ['GET /api/accounts', 'POST /api/mcp', 'DELETE /api/mcp'] },
  { to: '/connections', label: 'Connections', icon: Plug, shortcut: 'goConnections', routes: ['GET /api/accounts', 'POST /api/link-token'] },
] as const

// The page with the prompt that rebuilds Chasewell. It calls no /api route.
export const SETUP_PAGE = { to: '/make-this-for-yourself', label: 'Make this for yourself', icon: Hammer, routes: [] as readonly string[] }

export function pageOf(pathname: string): { routes: readonly string[] } {
  if (pathname.startsWith(SETUP_PAGE.to)) return SETUP_PAGE
  return NAV.find((n) => (n.to === '/' ? pathname === '/' : pathname.startsWith(n.to))) || NAV[0]
}
