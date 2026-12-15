import * as React from 'react'
import { Link } from 'react-router'
import { AlertTriangle, FileText, Info, PartyPopper, PlugZap, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ApiError, type Collections } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatBalances, listText } from '../../shared/format.mjs'

const list = listText

// Customers whose reminder notes could not all be read. Shown above the
// customers, so it is seen before anyone is reminded; their rows say
// "History unavailable".
export function MissingHistoryNote({ data, className }: { data: Collections; className?: string }) {
  const missing = data.remindersMissing || 0
  if (!missing) return null
  return (
    <p role="status" className={cn('flex items-start gap-2 text-xs text-foreground', className)}>
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
      <span>
        Couldn't load the reminder history for {missing === 1 ? '1 customer' : `${missing.toLocaleString('en-US')} customers`}. Check their notes in HubSpot
        before you remind {missing === 1 ? 'this customer' : 'them'}.
      </span>
    </p>
  )
}

// What the numbers leave out: lists that stopped at the record cap, and
// customers who owe money but share an email. Shown on Overview and Collections.
export function DataNotes({ data, className }: { data: Collections; className?: string }) {
  const leftOut = data.leftOut.flatMap((g) => g.customers)
  const unconverted = unconvertedNote(data)
  if (!data.capped.length && !leftOut.length && !unconverted) return null
  return (
    <div className={cn('space-y-2 text-xs text-muted-foreground', className)}>
      {data.capped.length > 0 && (
        <p className="flex items-start gap-2">
          <Info className="mt-0.5 size-3.5 shrink-0" />
          <span>
            Showing the first {data.maxRecords.toLocaleString('en-US')} {list(data.capped)}, so the totals may miss some.
          </span>
        </p>
      )}
      {leftOut.length > 0 && (
        <p className="flex max-w-3xl items-start gap-2">
          <Info className="mt-0.5 size-3.5 shrink-0" />
          <span>
            Left out: {list(leftOut)}. {leftOut.length === 1 ? 'This customer shares' : 'These customers share'} an email with another QuickBooks
            customer, so Chasewell can't tell which HubSpot contact is theirs. Give each customer its own email in QuickBooks to include them.
          </span>
        </p>
      )}
      {unconverted && (
        <p className="flex max-w-3xl items-start gap-2">
          <Info className="mt-0.5 size-3.5 shrink-0" />
          <span>{unconverted}</span>
        </p>
      )}
    </div>
  )
}

// "Not in the totals: Riverside Dental Care (£1,325.50). Add an exchange
// rate to the invoice in QuickBooks to include it." Names each customer
// whose open invoices QuickBooks gives no rate for, with what they leave
// out. Null when every open invoice is in the totals.
export function unconvertedNote(data: Pick<Collections, 'unconverted' | 'customers'>) {
  if (!data.unconverted?.length) return null
  const left = data.customers
    .map((c) => ({ name: c.name, invoices: c.invoices.filter((i) => i.homeBalance === null) }))
    .filter((c) => c.invoices.length)
  const invoices = left.reduce((n, c) => n + c.invoices.length, 0)
  const named = left.map((c) => `${c.name} (${formatBalances(balancesOf(c.invoices))})`)
  const one = invoices === 1
  return `Not in the totals: ${list(named)}. Add an exchange rate to ${one ? 'the invoice' : 'the invoices'} in QuickBooks to include ${one ? 'it' : 'them'}.`
}

function balancesOf(invoices: { balance: number; currency: string }[]) {
  const by = new Map<string, number>()
  for (const i of invoices) by.set(i.currency, (by.get(i.currency) || 0) + i.balance)
  return [...by].map(([currency, owed]) => ({ currency, owed }))
}

// The empty state of Overview and Collections. When everyone who owes money
// was left out, it says so instead of "No one owes you money"; with no
// invoices at all, it says that instead of "Every invoice is paid".
export function NothingOwed({ data }: { data: Collections }) {
  const leftOut = data.leftOut.length > 0
  if (data.invoicesRead === 0)
    return (
      <EmptyState icon={<FileText />} title="No invoices yet.">
        Invoices you send in QuickBooks show here.
      </EmptyState>
    )
  return (
    <>
      <EmptyState icon={leftOut ? <Info /> : <PartyPopper />} title={leftOut ? 'No customers to show.' : 'No one owes you money.'}>
        {leftOut ? 'Everyone who owes money shares an email with another customer.' : 'Every invoice is paid.'}
      </EmptyState>
      <DataNotes data={data} className="border-t px-6 py-4" />
    </>
  )
}

export function EmptyState({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon: React.ReactNode
  title: string
  children?: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-14 text-center', className)}>
      <span className="mb-4 inline-flex size-10 items-center justify-center rounded-lg border bg-secondary text-muted-foreground [&_svg]:size-5">{icon}</span>
      <h2 className="text-[15px] font-semibold">{title}</h2>
      {children && <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

// The state of a screen whose data could not load. "Not connected" and
// "needs reconnect" answers send the user to Connections instead.
export function LoadError({ error, retry, what }: { error: unknown; retry: () => void; what: string }) {
  if (error instanceof ApiError && (error.code === 'not_connected' || error.code === 'needs_reconnect')) {
    return (
      <EmptyState
        icon={<PlugZap />}
        title={error.code === 'not_connected' ? 'Connect your apps' : 'Reconnect your apps'}
        action={
          <Button asChild>
            <Link to="/connections">Go to Connections</Link>
          </Button>
        }
      >
        {error.message}
      </EmptyState>
    )
  }
  return (
    <div role="alert" className="flex flex-col items-center px-6 py-14 text-center">
      <span className="mb-4 inline-flex size-10 items-center justify-center rounded-lg border bg-secondary text-destructive">
        <AlertTriangle className="size-5" />
      </span>
      <h2 className="text-[15px] font-semibold">Couldn't load {what}.</h2>
      <p className="mt-1 max-w-md text-[13px] break-words text-muted-foreground">{error instanceof Error ? error.message : String(error)}</p>
      <Button variant="outline" className="mt-5" onClick={retry}>
        <RefreshCw /> Try again
      </Button>
      {error instanceof ApiError && error.details && <ErrorDetails details={error.details} />}
    </div>
  )
}

// The raw answer behind a plain message, for whoever needs to look into it.
export function ErrorDetails({ details }: { details: string }) {
  const [open, setOpen] = React.useState(false)
  const id = React.useId()
  return (
    <div className="mt-3 flex max-w-md flex-col items-center">
      <Button variant="ghost" size="sm" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className="text-muted-foreground">
        {open ? 'Hide details' : 'Show details'}
      </Button>
      {open && (
        <p id={id} className="mt-2 rounded-md border bg-secondary px-3 py-2 text-left font-mono text-xs [overflow-wrap:anywhere] text-muted-foreground">
          {details}
        </p>
      )}
    </div>
  )
}
