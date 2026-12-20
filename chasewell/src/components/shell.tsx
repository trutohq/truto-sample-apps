import * as React from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router'
import { motion } from 'motion/react'
import { AlertTriangle, CodeXml, Menu, Monitor, Moon, RefreshCw, Search, Sun } from 'lucide-react'
import { BuiltWithTruto, Logo } from '@/components/brand'
import { CommandMenu } from '@/components/command-menu'
import { ShortcutSheet } from '@/components/shortcut-sheet'
import { UnderTheHood } from '@/components/under-the-hood'
import { Button, Kbd } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/misc'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { useAccounts, useConnect, useConnecting } from '@/lib/hooks'
import { NAV, SETUP_PAGE } from '@/lib/nav'
import { modKey, useSequenceStarter, useShortcut, withShortcut } from '@/lib/shortcuts'
import { useTheme, type ThemeChoice } from '@/lib/theme'
import { useUi } from '@/lib/ui'
import { cn } from '@/lib/utils'

function Nav({ onNavigate, layoutId }: { onNavigate?: () => void; layoutId: string }) {
  const { pathname } = useLocation()
  return (
    <nav className="flex flex-col gap-px" aria-label="Pages">
      {NAV.map(({ to, label, icon: Icon, shortcut }) => {
        const active = to === '/' ? pathname === '/' : pathname.startsWith(to)
        return (
          <Tooltip key={to} side="right" content={withShortcut(label, shortcut)}>
            <NavLink
              to={to}
              onClick={onNavigate}
              className={cn(
                'relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium transition-colors duration-150 max-lg:h-10',
                active ? 'text-foreground' : 'text-muted-foreground hover:bg-hover hover:text-foreground'
              )}
            >
              {active && (
                <motion.span layoutId={layoutId} className="glow absolute inset-0 rounded-md bg-accent" transition={{ type: 'spring', bounce: 0.12, duration: 0.35 }}>
                  <span aria-hidden className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-mint" />
                </motion.span>
              )}
              <Icon className={cn('relative size-4', active && 'text-primary')} />
              <span className="relative">{label}</span>
            </NavLink>
          </Tooltip>
        )
      })}
    </nav>
  )
}

const THEMES: { value: ThemeChoice; label: string; icon: typeof Moon }[] = [
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'system', label: 'Match the system', icon: Monitor },
]

function ThemeSwitch() {
  const { choice, setChoice } = useTheme()
  return (
    <div role="radiogroup" aria-label="Theme" className="inline-flex h-7 items-center rounded-md border p-0.5">
      {THEMES.map(({ value, label, icon: Icon }) => (
        <Tooltip key={value} content={value === 'system' ? label : withShortcut(label, 'theme')}>
          <button
            type="button"
            role="radio"
            aria-checked={choice === value}
            aria-label={label}
            onClick={() => setChoice(value)}
            className={cn(
              'inline-flex h-6 w-7 items-center justify-center rounded-[5px] transition-colors duration-150',
              choice === value ? 'bg-hover text-foreground' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Icon className="size-3.5" />
          </button>
        </Tooltip>
      ))}
    </div>
  )
}

function SearchButton({ className }: { className?: string }) {
  const { setCommandOpen } = useUi()
  return (
    <button
      type="button"
      onClick={() => setCommandOpen(true)}
      className={cn(
        'flex h-8 w-full items-center gap-2 rounded-md border bg-card px-2.5 text-[13px] text-muted-foreground transition-colors duration-150 hover:border-border-strong hover:text-foreground',
        className
      )}
    >
      <Search className="size-3.5" />
      <span className="flex-1 truncate text-left whitespace-nowrap">Jump to…</span>
      <span className="flex gap-0.5">
        <Kbd>{modKey}</Kbd>
        <Kbd>K</Kbd>
      </span>
    </button>
  )
}

function Workspace() {
  const { data } = useAccounts()
  const name = data?.workspace.name || 'Northwind Dental'
  return (
    <div className="flex min-w-0 items-center gap-2.5 px-1">
      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-secondary text-[11px] font-semibold text-muted-foreground ring-1 ring-border">
        {name
          .split(/\s+/)
          .map((w) => w[0])
          .slice(0, 2)
          .join('')}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-medium">{name}</span>
        <span className="block truncate text-xs text-muted-foreground">{data?.workspace.demo ? 'Dental lab · demo' : 'Dental lab'}</span>
      </span>
    </div>
  )
}

// The page with the prompt that rebuilds Chasewell on the reader's own Truto account.
function SetupLink({ onNavigate }: { onNavigate?: () => void }) {
  const { to, label, icon: Icon } = SETUP_PAGE
  return (
    <NavLink
      to={to}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium transition-colors duration-150 max-lg:h-10',
          isActive ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-hover hover:text-foreground'
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon className={cn('size-4', isActive && 'text-primary')} />
          <span>{label}</span>
        </>
      )}
    </NavLink>
  )
}

function SidebarFooter({ onNavigate }: { onNavigate?: () => void }) {
  const { hoodOpen, setHoodOpen } = useUi()
  return (
    <div className="mt-auto space-y-3">
      <div className="flex flex-col gap-px">
        <SetupLink onNavigate={onNavigate} />
        <Tooltip content={withShortcut('The Truto calls behind this screen', 'hood')}>
          <button
            type="button"
            aria-pressed={hoodOpen}
            onClick={() => setHoodOpen(!hoodOpen)}
            className={cn(
              'flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium transition-colors duration-150 max-lg:h-10',
              hoodOpen ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-hover hover:text-foreground'
            )}
          >
            <CodeXml className="size-4" />
            <span className="flex-1 text-left">Under the hood</span>
            <span className={cn('h-4 w-7 rounded-full p-0.5 transition-colors', hoodOpen ? 'bg-primary' : 'bg-hover ring-1 ring-border-strong')}>
              <span className={cn('block size-3 rounded-full bg-card transition-transform duration-150', hoodOpen && 'translate-x-3')} />
            </span>
          </button>
        </Tooltip>
      </div>
      <div className="space-y-2 border-t pt-3">
        <Workspace />
        <BuiltWithTruto />
      </div>
    </div>
  )
}

// Shown above every page while an app needs reconnecting.
function ReconnectBanner() {
  const { data } = useAccounts()
  const connect = useConnect()
  const connecting = useConnecting()
  const { pathname } = useLocation()
  const broken = data?.apps.filter((a) => a.account?.status === 'reconnect') || []
  // Connections shows its own Reconnect button on the app's row.
  if (!broken.length || pathname === '/connections') return null
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2.5 sm:px-8" role="status">
      <AlertTriangle className="size-4 shrink-0 text-age-2" />
      <p className="min-w-0 flex-1 text-[13px]">
        <span className="font-medium">
          {broken.map((a) => a.label).join(' and ')} {broken.length > 1 ? 'need' : 'needs'} reconnecting.
        </span>{' '}
        <span className="text-muted-foreground">Reconnect to load your collections again.</span>
      </p>
      {broken.map((a) => (
        <Button key={a.integration} size="sm" variant="outline" disabled={connecting} onClick={() => connect.mutate({ integration: a.integration, accountId: a.account!.id, label: a.label })}>
          Reconnect{broken.length > 1 ? ` ${a.label}` : ''}
        </Button>
      ))}
    </div>
  )
}

// The shortcuts that work on every page.
function GlobalShortcuts() {
  const navigate = useNavigate()
  const { setCommandOpen, commandOpen, setHelpOpen, hoodOpen, setHoodOpen } = useUi()
  const { toggle } = useTheme()
  useSequenceStarter()
  useShortcut('mod+k', () => setCommandOpen(!commandOpen))
  useShortcut('?', () => setHelpOpen(true))
  useShortcut('u', () => setHoodOpen(!hoodOpen))
  useShortcut('t', toggle)
  useShortcut('g o', () => navigate('/'))
  useShortcut('g c', () => navigate('/collections'))
  useShortcut('g a', () => navigate('/agent'))
  useShortcut('g n', () => navigate('/connections'))
  return null
}

export function Shell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false)
  const { setCommandOpen, hoodOpen } = useUi()
  return (
    <div className="min-h-dvh lg:pl-[232px]">
      <GlobalShortcuts />
      <aside className="fixed inset-y-0 left-0 hidden w-[232px] flex-col gap-4 px-3 py-3 lg:flex">
        <div className="flex h-8 items-center justify-between px-1.5">
          <Logo />
          <ThemeSwitch />
        </div>
        <SearchButton />
        <Nav layoutId="nav-desktop" />
        <SidebarFooter />
      </aside>

      <header className="sticky top-0 z-30 flex h-12 items-center justify-between gap-2 border-b bg-background/85 px-3 backdrop-blur-md lg:hidden">
        <Logo />
        <div className="flex items-center">
          <Button variant="ghost" size="icon" aria-label="Search or jump to" onClick={() => setCommandOpen(true)}>
            <Search className="size-[18px]" />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Open menu" onClick={() => setOpen(true)}>
            <Menu className="size-[18px]" />
          </Button>
        </div>
      </header>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="gap-4 bg-background px-3 py-3">
          <div className="flex h-10 items-center gap-3 px-1.5 pr-12">
            <SheetTitle>
              <Logo />
            </SheetTitle>
            <ThemeSwitch />
          </div>
          <SheetDescription className="sr-only">Menu</SheetDescription>
          <Nav layoutId="nav-mobile" onNavigate={() => setOpen(false)} />
          <SidebarFooter onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>

      {/* The content sits on a raised surface, inset from the canvas on wide screens. */}
      <div className={cn('min-h-dvh lg:py-2 lg:pr-2', hoodOpen && 'pb-[46dvh] lg:pb-[calc(40dvh+8px)]')}>
        <div className="min-h-[calc(100dvh-16px)] lg:card-edge lg:rounded-xl lg:border lg:bg-card">
          <ReconnectBanner />
          <main className="mx-auto w-full max-w-[1120px] px-4 py-5 sm:px-8 sm:py-8">{children}</main>
        </div>
      </div>

      <UnderTheHood />
      <CommandMenu />
      <ShortcutSheet />
    </div>
  )
}

// A page's title, with its actions on the same row at every width.
export function PageHeader({ title, actions }: { title: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex items-center justify-between gap-4 sm:mb-8">
      <h1 className="min-w-0 truncate text-xl leading-7 font-semibold tracking-[-0.015em]">{title}</h1>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  )
}

// Reads HubSpot and QuickBooks again. An icon on phones, with its label from 640 px.
export function RefreshButton({ refetch, fetching }: { refetch: () => void; fetching: boolean }) {
  return (
    <Tooltip content="Read HubSpot and QuickBooks again">
      <Button variant="ghost" onClick={refetch} disabled={fetching} aria-label="Refresh" className="max-sm:w-10 max-sm:px-0">
        <RefreshCw className={fetching ? 'animate-spin' : ''} />
        <span className="max-sm:hidden">Refresh</span>
      </Button>
    </Tooltip>
  )
}
