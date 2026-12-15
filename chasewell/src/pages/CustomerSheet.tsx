import * as React from 'react'
import { BellRing, Briefcase, Loader2, Mail, Phone, UserX } from 'lucide-react'
import { DaysLabel, ToneBadge } from '@/components/age'
import { Avatar } from '@/components/avatar'
import { DrawnCheck } from '@/components/drawn-check'
import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { Chip, Tooltip } from '@/components/ui/misc'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import type { Customer, Tone } from '@/lib/api'
import { cannotRemind, emailFor, noteForScreen, useRemind } from '@/lib/remind'
import { withShortcut } from '@/lib/shortcuts'
import { useUi } from '@/lib/ui'
import { cn } from '@/lib/utils'
import { formatBalances, formatDate, formatMoney } from '../../shared/format.mjs'
import { TONE_LABEL, TONES } from '../../shared/reminder.mjs'

function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="px-4 py-4 sm:px-6">
      <div className="mb-2.5 flex min-h-6 items-center justify-between gap-3">
        <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

function ContactDetails({ customer }: { customer: Customer }) {
  const contact = customer.contact
  if (!contact) {
    return (
      <p className="flex items-start gap-2 text-[13px] text-muted-foreground">
        <UserX className="mt-0.5 size-4 shrink-0" />
        <span>
          No matching HubSpot contact. Add a contact with{' '}
          {customer.email ? <span className="font-medium break-all text-foreground">{customer.email}</span> : 'this customer\'s email'} in HubSpot to log reminders.
        </span>
      </p>
    )
  }
  const rows = [
    { icon: Mail, value: contact.email, href: contact.email ? `mailto:${contact.email}` : undefined },
    { icon: Phone, value: contact.phone, href: contact.phone ? `tel:${contact.phone.replace(/[^\d+]/g, '')}` : undefined },
    { icon: Briefcase, value: contact.jobTitle },
  ].filter((r) => r.value)
  return (
    <div>
      <p className="text-[13px] font-medium">{contact.name}</p>
      <ul className="mt-0.5">
        {rows.map(({ icon: Icon, value, href }) => (
          <li key={value} className="flex min-h-7 items-center gap-2 text-[13px] text-muted-foreground max-sm:min-h-9">
            <Icon className="size-3.5 shrink-0" />
            {href ? (
              <a href={href} className="break-all text-foreground underline-offset-4 hover:underline">
                {value}
              </a>
            ) : (
              <span>{value}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

// The reminder as the email it will be: From, To, Subject and body, in the
// tone picked above it. Only the email changes with the tone; the note
// written to HubSpot is the same for every tone.
function Reminder({ customer, business }: { customer: Customer; business: string }) {
  const { toneFor, setTone } = useUi()
  const email = React.useMemo(() => emailFor(customer, business, toneFor[customer.id]), [customer, business, toneFor])
  const to = customer.contact ? `${customer.contact.name} <${customer.contact.email || customer.email}>` : customer.email || 'No email on file'

  return (
    <Section title="Reminder" aside={<ToneBadge tone={email.tone as Tone} />}>
      <div className="mb-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Tone">
        {TONES.map((tone) => (
          <Chip key={tone} active={email.tone === tone} onClick={() => setTone(customer.id, tone as Tone)}>
            {tone === 'final' ? 'Final' : TONE_LABEL[tone as Tone]}
            {email.suggested === tone && <span className={cn('text-[11px]', email.tone === tone ? 'text-accent-foreground' : 'text-muted-foreground')}>· Suggested</span>}
          </Chip>
        ))}
      </div>
      <div className="overflow-hidden rounded-lg border bg-background">
        <dl className="grid grid-cols-[64px_minmax(0,1fr)] gap-y-1 border-b px-4 py-3 text-[13px]">
          <dt className="text-muted-foreground">From</dt>
          <dd className="truncate">{business} billing</dd>
          <dt className="text-muted-foreground">To</dt>
          <dd className="truncate">{to}</dd>
          <dt className="text-muted-foreground">Subject</dt>
          <dd className="font-medium">{email.subject}</dd>
        </dl>
        {/* The body grows with its text: only the panel's middle scrolls. */}
        <pre className="px-4 py-3 font-sans text-[13px] leading-relaxed whitespace-pre-wrap text-foreground/90">{email.body}</pre>
      </div>
    </Section>
  )
}

// The panel's footer, always in view: Copy email and Mark as reminded, in the tone picked above.
function ReminderActions({ customer, business }: { customer: Customer; business: string }) {
  const remind = useRemind()
  const { toneFor, pending } = useUi()
  const email = emailFor(customer, business, toneFor[customer.id])
  const full = `Subject: ${email.subject}\n\n${email.body}`
  const reason = cannotRemind(customer)
  const busy = pending.has(customer.id)
  const done = reason === 'Already reminded today'
  return (
    <footer className="shrink-0 border-t bg-card px-4 py-3 sm:px-6">
      {!customer.contact && <p className="mb-2 text-xs text-muted-foreground">Not in HubSpot</p>}
      <div className="flex gap-2">
        <Tooltip content={withShortcut('Copy the email to send it yourself', 'copy')}>
          <span className="flex-1">
            <CopyButton text={full} label="Copy email" size="lg" className="w-full" />
          </span>
        </Tooltip>
        <Tooltip content={reason || withShortcut('Note the reminder on the HubSpot contact', 'remind')}>
          <span className="flex-1">
            <Button size="lg" className="w-full" disabled={Boolean(reason) || busy} onClick={() => remind(customer)}>
              {busy ? <Loader2 className="animate-spin" /> : done ? <DrawnCheck customerId={customer.id} className="text-current" /> : <BellRing />}
              {busy ? 'Saving…' : done ? 'Reminded today' : 'Mark as reminded'}
            </Button>
          </span>
        </Tooltip>
      </div>
    </footer>
  )
}

export function CustomerSheet({ customer, business, onClose }: { customer: Customer | null; business: string; onClose: () => void }) {
  // Keep the last customer while the panel slides out.
  const [shown, setShown] = React.useState(customer)
  if (customer && customer !== shown) setShown(customer)
  const c = customer || shown
  return (
    <Sheet open={Boolean(customer)} onOpenChange={(open) => !open && onClose()}>
      {/* Focus the panel itself, not its first link, so J, K, R and C work at once. */}
      <SheetContent
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          ;(e.currentTarget as HTMLElement)?.focus()
        }}
        // On close, the keyboard goes back to the row of the customer shown
        // last (J and K may have moved on from the one first opened).
        onCloseAutoFocus={(e) => {
          if (!c) return
          const row = document.querySelector<HTMLElement>(`[data-row="${CSS.escape(c.id)}"]`)
          const target = row && (row.tabIndex >= 0 ? row : row.querySelector<HTMLElement>('button'))
          if (!target) return
          e.preventDefault()
          target.focus()
        }}
        tabIndex={-1}
      >
        {c && (
          <>
            {/* Header and footer stay; the middle scrolls. The close button sits in the header's right space. */}
            <header className="flex shrink-0 items-start gap-3 border-b px-4 pt-4 pr-14 pb-4 sm:px-6">
              <Avatar name={c.name} className="mt-0.5 size-9 text-xs" />
              <div className="min-w-0">
                <SheetTitle className="text-[17px] leading-snug font-semibold tracking-[-0.01em]">{c.name}</SheetTitle>
                <SheetDescription className="mt-0.5 text-[13px] text-muted-foreground">
                  Owes <span className="tabular font-medium text-foreground">{formatBalances(c.balances)}</span> across {c.openInvoices}{' '}
                  {c.openInvoices === 1 ? 'invoice' : 'invoices'}
                </SheetDescription>
              </div>
            </header>
            <div className="min-h-0 flex-1 divide-y overflow-y-auto overscroll-contain">
            <Section title="Contact">
              <ContactDetails customer={c} />
            </Section>
            <Section title="Open invoices">
              <ul className="divide-y rounded-lg border">
                {c.invoices.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-medium">
                        #{i.number}
                        {i.summary && <span className="font-normal text-muted-foreground"> · {i.summary}</span>}
                      </span>
                      <span className="block text-xs text-muted-foreground">Due {formatDate(i.dueDate)}</span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-0.5">
                      <span className="tabular text-[13px] font-medium">{formatMoney(i.balance, i.currency)}</span>
                      <DaysLabel days={i.daysOverdue} />
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
            <Reminder key={c.id} customer={c} business={business} />
            <Section title="Reminder history">
              {c.historyUnavailable && (
                <p className="mb-3 text-[13px] text-muted-foreground">Couldn't load this customer's reminder notes from HubSpot, so this history may be incomplete.</p>
              )}
              {c.historyUnavailable && c.reminders.length === 0 ? null : c.reminders.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">No reminders yet.</p>
              ) : (
                <ol className="space-y-3">
                  {c.reminders.map((r) => (
                    <li key={r.id} className="flex gap-3">
                      <span className={cn('mt-1.5 size-1.5 shrink-0 rounded-full', r.id.startsWith('pending-') ? 'animate-pulse bg-muted-foreground' : 'bg-primary')} />
                      <span className="min-w-0">
                        <span className="block text-[13px] font-medium">{formatDate(r.at)}</span>
                        <span className="block text-[13px] break-words text-muted-foreground">{noteForScreen(r.text, c.currency)}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </Section>
            </div>
            <ReminderActions key={`actions-${c.id}`} customer={c} business={business} />
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
