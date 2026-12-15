import { useNavigate } from 'react-router'
import { Command } from 'cmdk'
import { toast } from 'sonner'
import { BellRing, CodeXml, Copy, Keyboard, Moon, Sparkles, Sun } from 'lucide-react'
import { DaysLabel } from '@/components/age'
import { Avatar } from '@/components/avatar'
import { copyText } from '@/components/copy-button'
import { NAV, SETUP_PAGE } from '@/lib/nav'
import { Kbd } from '@/components/ui/button'
import type { Customer } from '@/lib/api'
import { useCollections } from '@/lib/hooks'
import { cannotRemind, emailText, useRemind } from '@/lib/remind'
import { SHORTCUTS, type ShortcutName } from '@/lib/shortcuts'
import { useTheme } from '@/lib/theme'
import { useUi } from '@/lib/ui'
import { formatBalances } from '../../shared/format.mjs'

function Keys({ name }: { name: ShortcutName }) {
  return (
    <span className="ml-auto flex gap-0.5 pl-3">
      {SHORTCUTS[name].keys.map((k) => (
        <Kbd key={k}>{k}</Kbd>
      ))}
    </span>
  )
}

const itemClass =
  'flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-[13px] text-foreground select-none data-[selected=true]:bg-hover [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground max-sm:h-11'
// What a customer's row in the menu matches on.
const customerValue = (c: Customer) => `${c.name} ${c.company || ''} ${c.email || ''} ${c.contact?.name || ''} ${c.id}`

const groupClass =
  '[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground'

// ⌘K / Ctrl K: go to a page or a customer, act on the customer in front of
// you, create MCP servers, switch the theme, or open Under the hood.
export function CommandMenu() {
  const navigate = useNavigate()
  const { commandOpen, setCommandOpen, activeCustomerId, toneFor, hoodOpen, setHoodOpen, setHelpOpen } = useUi()
  const { dark, toggle } = useTheme()
  const collections = useCollections()
  const remind = useRemind()
  const data = collections.data
  const active = data?.customers.find((c) => c.id === activeCustomerId) || null
  const run = (action: () => void) => () => {
    setCommandOpen(false)
    action()
  }

  return (
    <Command.Dialog
      open={commandOpen}
      onOpenChange={setCommandOpen}
      label="Command menu"
      data-keyboard-owner=""
      loop
      overlayClassName="fixed inset-0 z-50 bg-black/40 animate-in fade-in-0 duration-150"
      contentClassName="fixed top-[12dvh] left-1/2 z-50 w-[calc(100%-24px)] max-w-[600px] -translate-x-1/2 overflow-hidden rounded-xl border bg-popover shadow-pop outline-none animate-in fade-in-0 zoom-in-[0.98] duration-150"
    >
      <Command.Input
        placeholder="Type a command or search…"
        className="h-12 w-full border-b bg-transparent px-4 text-[15px] outline-none placeholder:text-muted-foreground"
      />
      <Command.List className="max-h-[min(420px,60dvh)] overflow-y-auto overscroll-contain p-1.5">
        <Command.Empty className="py-10 text-center text-[13px] text-muted-foreground">No results.</Command.Empty>

        {active && (
          <Command.Group heading={active.name} className={groupClass}>
            <Command.Item
              className={itemClass}
              disabled={Boolean(cannotRemind(active))}
              // The name is left out, so typing a name finds the customer, not this action.
              value="mark as reminded"
              onSelect={run(() => void remind(active))}
            >
              <BellRing />
              Mark as reminded
              {cannotRemind(active) ? <span className="ml-auto text-xs text-muted-foreground">{cannotRemind(active)}</span> : <Keys name="remind" />}
            </Command.Item>
            <Command.Item
              className={itemClass}
              value="copy reminder email"
              onSelect={run(() =>
                copyText(emailText(active, data!.business, toneFor[active.id])).then(
                  () => toast.success('Reminder email copied', { description: active.name }),
                  () => toast.error('Couldn\'t copy the email')
                )
              )}
            >
              <Copy />
              Copy the reminder email
              <Keys name="copy" />
            </Command.Item>
          </Command.Group>
        )}

        <Command.Group heading="Pages" className={groupClass}>
          {NAV.map(({ to, label, icon: Icon, shortcut }) => (
            <Command.Item key={to} className={itemClass} value={`go to ${label}`} onSelect={run(() => navigate(to))}>
              <Icon />
              {label}
              <Keys name={shortcut} />
            </Command.Item>
          ))}
        </Command.Group>

        {/* Actions come before the customers: a list of hundreds of customers,
            each matching almost any two letters, would push them out of reach.
            (cmdk keeps the groups in this order whatever matches best.) */}
        <Command.Group heading="Actions" className={groupClass}>
          <Command.Item className={itemClass} value="create mcp servers ai agent" onSelect={run(() => navigate('/agent', { state: { create: true } }))}>
            <Sparkles />
            Create MCP servers
          </Command.Item>
          <Command.Item className={itemClass} value="switch theme dark light" onSelect={run(toggle)}>
            {dark ? <Sun /> : <Moon />}
            {dark ? 'Switch to light theme' : 'Switch to dark theme'}
            <Keys name="theme" />
          </Command.Item>
          <Command.Item className={itemClass} value="under the hood truto calls developer" onSelect={run(() => setHoodOpen(!hoodOpen))}>
            <CodeXml />
            {hoodOpen ? 'Hide Under the hood' : 'Show Under the hood'}
            <Keys name="hood" />
          </Command.Item>
          <Command.Item className={itemClass} value="keyboard shortcuts help" onSelect={run(() => setHelpOpen(true))}>
            <Keyboard />
            Keyboard shortcuts
            <Keys name="help" />
          </Command.Item>
          <Command.Item className={itemClass} value="make this for yourself setup prompt rebuild" onSelect={run(() => navigate(SETUP_PAGE.to))}>
            <SETUP_PAGE.icon />
            {SETUP_PAGE.label}
          </Command.Item>
        </Command.Group>

        {data && data.customers.length > 0 && (
          <Command.Group heading="Customers" className={groupClass}>
            {data.customers.map((c) => (
              <Command.Item
                key={c.id}
                className={itemClass}
                value={customerValue(c)}
                onSelect={run(() => navigate(`/collections?customer=${encodeURIComponent(c.id)}`))}
              >
                <Avatar name={c.name} className="size-5" />
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                <DaysLabel days={c.daysOverdue} className="max-sm:hidden" />
                <span className="tabular min-w-24 text-right text-muted-foreground">{formatBalances(c.balances)}</span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
      </Command.List>
    </Command.Dialog>
  )
}
