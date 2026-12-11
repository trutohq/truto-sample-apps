import * as React from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { BellRing, Briefcase, Check, Loader2, Mail, Phone, UserX } from 'lucide-react'
import { DaysBadge, ToneBadge } from '@/components/age'
import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { api, ApiError, type Collections, type Customer, type Tone } from '@/lib/api'
import { useAccounts, useConnect } from '@/lib/hooks'
import { formatDate, formatMoney } from '../../shared/format.mjs'
import { reminderEmail } from '../../shared/reminder.mjs'

function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="border-t px-4 py-5 sm:px-6">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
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
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <UserX className="mt-0.5 size-4 shrink-0" />
        No matching HubSpot contact. Add a contact with {customer.email ? <span className="font-medium break-all text-foreground">{customer.email}</span> : 'this customer\'s email'} in HubSpot to log reminders.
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
      <p className="text-sm font-medium">{contact.name}</p>
      <ul className="mt-1">
        {rows.map(({ icon: Icon, value, href }) => (
          <li key={value} className="flex items-center gap-2 text-sm text-muted-foreground">
            <Icon className="size-4 shrink-0" />
            {href ? (
              <a href={href} className="inline-flex min-h-9 items-center break-all text-foreground underline-offset-4 hover:underline">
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

function Reminder({ customer, business }: { customer: Customer; business: string }) {
  const client = useQueryClient()
  const accounts = useAccounts()
  const connect = useConnect()
  const email = React.useMemo(
    () => reminderEmail({ customer: { name: customer.name, firstName: customer.contact?.firstName }, invoices: customer.invoices, sender: business }),
    [customer, business]
  )
  const full = `Subject: ${email.subject}\n\n${email.body}`
  const mark = useMutation({
    mutationFn: () => api.markReminded(customer.id),
    onSuccess: ({ note, lastReminder }) => {
      client.setQueryData<Collections>(['collections'], (old) =>
        old && {
          ...old,
          customers: old.customers.map((c) =>
            c.id === customer.id ? { ...c, lastReminder, reminders: c.reminders.some((r) => r.id === note.id) ? c.reminders : [note, ...c.reminders] } : c
          ),
        }
      )
      toast.success('Reminder noted in HubSpot', { description: note.text })
    },
    onError: (error) => {
      // HubSpot connected without permission to write notes: reconnecting asks for it again.
      const hubspot = accounts.data?.apps.find((a) => a.integration === 'hubspot')?.account
      const reconnect =
        error instanceof ApiError && error.code === 'missing_scope' && hubspot
          ? { label: 'Reconnect HubSpot', onClick: () => connect.mutate({ integration: 'hubspot', accountId: hubspot.id }) }
          : undefined
      toast.error('Couldn\'t write the note to HubSpot', { description: error.message, duration: 10_000, action: reconnect })
    },
  })
  const remindedToday = customer.lastReminder?.slice(0, 10) === new Date().toISOString().slice(0, 10)

  return (
    <Section title="Reminder" aside={<ToneBadge tone={email.tone as Tone} />}>
      <div className="rounded-lg border bg-secondary/50">
        <p className="border-b px-4 py-3 text-sm font-medium">{email.subject}</p>
        <pre data-lenis-prevent className="max-h-72 overflow-auto px-4 py-3 font-sans text-sm leading-relaxed whitespace-pre-wrap text-foreground/90">
          {email.body}
        </pre>
      </div>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <CopyButton text={full} label="Copy email" size="lg" className="sm:flex-1" />
        <Button size="lg" className="sm:flex-1" disabled={!customer.contact || mark.isPending || mark.isSuccess || remindedToday} onClick={() => mark.mutate()}>
          {mark.isPending ? <Loader2 className="animate-spin" /> : mark.isSuccess || remindedToday ? <Check /> : <BellRing />}
          {mark.isPending ? 'Saving to HubSpot…' : mark.isSuccess || remindedToday ? 'Reminded today' : 'Mark as reminded'}
        </Button>
      </div>
      {!customer.contact && <p className="mt-2 text-xs text-muted-foreground">Mark as reminded needs a matching HubSpot contact.</p>}
    </Section>
  )
}

export function CustomerSheet({ customer, business, onClose }: { customer: Customer | null; business: string; onClose: () => void }) {
  // Keep the last customer while the panel slides out.
  const [shown, setShown] = React.useState(customer)
  if (customer && customer !== shown) setShown(customer)
  const c = customer || shown
  return (
    <Sheet open={Boolean(customer)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent>
        {c && (
          <div className="flex-1 overflow-y-auto" data-lenis-prevent>
            <header className="px-4 pt-5 pr-14 pb-5 sm:px-6">
              <SheetTitle className="text-lg leading-snug font-semibold">{c.name}</SheetTitle>
              <SheetDescription className="mt-1 text-sm text-muted-foreground">
                Owes <span className="tabular font-semibold text-foreground">{formatMoney(c.owed, c.currency)}</span> across {c.openInvoices}{' '}
                {c.openInvoices === 1 ? 'invoice' : 'invoices'}
              </SheetDescription>
            </header>
            <Section title="Contact">
              <ContactDetails customer={c} />
            </Section>
            <Section title="Open invoices">
              <ul className="divide-y rounded-lg border">
                {c.invoices.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">#{i.number}</span>
                      <span className="block text-xs text-muted-foreground">Due {formatDate(i.dueDate)}</span>
                    </span>
                    <span className="flex flex-col items-end gap-1">
                      <span className="tabular text-sm font-semibold">{formatMoney(i.balance, i.currency)}</span>
                      <DaysBadge days={i.daysOverdue} />
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
            <Reminder key={c.id} customer={c} business={business} />
            <Section title="Reminder history">
              {c.reminders.length === 0 ? (
                <p className="text-sm text-muted-foreground">No reminders yet.</p>
              ) : (
                <ol className="space-y-3">
                  {c.reminders.map((r) => (
                    <li key={r.id} className="flex gap-3">
                      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-500" />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">{formatDate(r.at)}</span>
                        <span className="block text-sm break-words text-muted-foreground">{r.text}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </Section>
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
