import * as React from 'react'
import { NavLink, useLocation } from 'react-router'
import { motion } from 'motion/react'
import { AlertTriangle, Bot, LayoutDashboard, Menu, Plug, Users } from 'lucide-react'
import { Logo } from '@/components/brand'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { useAccounts, useConnect } from '@/lib/hooks'
import { cn } from '@/lib/utils'

const NAV = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/collections', label: 'Collections', icon: Users },
  { to: '/agent', label: 'AI agent', icon: Bot },
  { to: '/connections', label: 'Connections', icon: Plug },
]

function Nav({ onNavigate, layoutId }: { onNavigate?: () => void; layoutId: string }) {
  const { pathname } = useLocation()
  return (
    <nav className="flex flex-col gap-1">
      {NAV.map(({ to, label, icon: Icon }) => {
        const active = to === '/' ? pathname === '/' : pathname.startsWith(to)
        return (
          <NavLink
            key={to}
            to={to}
            onClick={onNavigate}
            className={cn(
              'relative flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors',
              active ? 'text-brand-900' : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            )}
          >
            {active && <motion.span layoutId={layoutId} className="absolute inset-0 rounded-md bg-brand-50 ring-1 ring-brand-100" transition={{ type: 'spring', bounce: 0.15, duration: 0.4 }} />}
            <Icon className="relative size-[18px]" />
            <span className="relative">{label}</span>
          </NavLink>
        )
      })}
    </nav>
  )
}

function Workspace() {
  const { data } = useAccounts()
  const name = data?.workspace.name || 'Northwind Dental'
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-card p-3">
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-slate-800 text-sm font-semibold text-white">
        {name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('')}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{name}</span>
        <span className="block text-xs text-muted-foreground">Demo workspace</span>
      </span>
    </div>
  )
}

// Shown above every page while an app needs reconnecting.
function ReconnectBanner() {
  const { data } = useAccounts()
  const connect = useConnect()
  const { pathname } = useLocation()
  const broken = data?.apps.filter((a) => a.account?.status === 'reconnect') || []
  // Connections shows its own Reconnect button on the app's card.
  if (!broken.length || pathname === '/connections') return null
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-amber-200 bg-amber-50 px-4 py-3 sm:px-8" role="status">
      <AlertTriangle className="size-5 shrink-0 text-amber-700" />
      <p className="min-w-0 flex-1 text-sm text-amber-900">
        <span className="font-medium">{broken.map((a) => a.label).join(' and ')} {broken.length > 1 ? 'need' : 'needs'} reconnecting.</span>{' '}
        Reconnect to load your collections again.
      </p>
      {broken.map((a) => (
        <Button
          key={a.integration}
          size="sm"
          variant="outline"
          className="border-amber-300 bg-white"
          disabled={connect.isPending}
          onClick={() => connect.mutate({ integration: a.integration, accountId: a.account!.id })}
        >
          Reconnect{broken.length > 1 ? ` ${a.label}` : ''}
        </Button>
      ))}
    </div>
  )
}

export function Shell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false)
  return (
    <div className="min-h-dvh lg:pl-64">
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r bg-card px-4 py-5 lg:flex">
        <div className="px-2 pb-6">
          <Logo />
        </div>
        <Nav layoutId="nav-desktop" />
        <div className="mt-auto">
          <Workspace />
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-card/90 px-4 backdrop-blur lg:hidden">
        <Logo />
        <Button variant="ghost" size="icon" aria-label="Open menu" onClick={() => setOpen(true)}>
          <Menu className="size-5" />
        </Button>
      </header>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="px-4 py-5">
          <SheetTitle className="px-2 pb-6">
            <Logo />
          </SheetTitle>
          <SheetDescription className="sr-only">Menu</SheetDescription>
          <Nav layoutId="nav-mobile" onNavigate={() => setOpen(false)} />
          <div className="mt-auto">
            <Workspace />
          </div>
        </SheetContent>
      </Sheet>

      <ReconnectBanner />
      <main className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-8 sm:py-8">{children}</main>
    </div>
  )
}

export function PageHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 sm:mb-8">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  )
}
