import * as React from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError, type Collections, type Customer, type Tone } from './api'
import { useAccounts, useConnect } from './hooks'
import { useUi } from './ui'
import { utcToday } from '../../shared/ageing.mjs'
import { formatBalances, formatMoney } from '../../shared/format.mjs'
import { isReminderNote, reminderEmail, reminderNoteText } from '../../shared/reminder.mjs'

// True when the customer's newest reminder is from today (UTC, as the server counts days).
export function remindedToday(customer: Pick<Customer, 'lastReminder'>, today = utcToday()) {
  return customer.lastReminder?.slice(0, 10) === today
}

// Why a customer cannot be reminded now, or null when it can.
export function cannotRemind(customer: Customer) {
  if (!customer.contact) return 'No HubSpot contact'
  if (remindedToday(customer)) return 'Already reminded today'
  return null
}

// The reminder email for a customer, in the tone picked for it (or the suggested one).
export function emailFor(customer: Customer, business: string, tone?: Tone) {
  return reminderEmail({ customer: { name: customer.name, firstName: customer.contact?.firstName }, invoices: customer.invoices, sender: business, tone })
}

export function emailText(customer: Customer, business: string, tone?: Tone) {
  const email = emailFor(customer, business, tone)
  return `Subject: ${email.subject}\n\n${email.body}`
}

// A reminder note as the screen shows it. The note keeps HubSpot's stored
// form ("Payment reminder sent on 12 Dec 2026 for invoice #1018 (4050.00 USD)");
// the history shows its invoices with money as everywhere else:
// "For invoice #1018 ($4,050.00)". Each amount is in the currency the note
// names; notes written before notes named one ("(4050.00)") are in
// `currency`, the customer's own. An invoice number is free text in
// QuickBooks ("INV 7"), so each piece is read up to its last "(amount)".
// Text it cannot read whole is shown as it is.
export function noteForScreen(text: string, currency: string | null = 'USD') {
  if (!isReminderNote(text)) return text
  const list = text.match(/ for invoices? (#.*)$/)?.[1]
  if (!list) return text
  const invoices = list.split(/, (?=#)/).map((piece) => piece.match(/^#(.+) \((\d+(?:\.\d+)?)(?: ([A-Z]{3}))?\)$/))
  if (invoices.some((m) => !m)) return text
  const shown = invoices.map((m) => `#${m![1]} (${formatMoney(Number(m![2]), m![3] || currency || 'USD')})`)
  return `For ${shown.length === 1 ? 'invoice' : 'invoices'} ${shown.join(', ')}`
}

// Customers reminded in the last 2 seconds, so their tick can draw itself once.
const justReminded = new Map<string, number>()
export function wasJustReminded(customerId: string) {
  return Date.now() - (justReminded.get(customerId) || 0) < 2000
}

export type RemindResult = { ok: true } | { ok: false; message: string; code?: string }

// "Mark as reminded", optimistic: the row shows today's reminder at once, and
// goes back as it was if HubSpot refuses. `quiet` leaves the toasts to the caller.
export function useRemind() {
  const client = useQueryClient()
  const accounts = useAccounts()
  const connect = useConnect()
  const { setPending } = useUi()

  return React.useCallback(
    async (customer: Customer, { quiet = false }: { quiet?: boolean } = {}): Promise<RemindResult> => {
      const update = (change: (c: Customer) => Customer) =>
        client.setQueryData<Collections>(['collections'], (old) => old && { ...old, customers: old.customers.map((c) => (c.id === customer.id ? change(c) : c)) })
      const before = client.getQueryData<Collections>(['collections'])?.customers.find((c) => c.id === customer.id) || customer
      const now = new Date().toISOString()
      const pendingNote = { id: `pending-${customer.id}`, text: reminderNoteText({ date: now.slice(0, 10), invoices: customer.invoices }), at: now }
      setPending(customer.id, true)
      justReminded.set(customer.id, Date.now())
      update((c) => ({ ...c, lastReminder: now, reminders: [pendingNote, ...c.reminders] }))
      try {
        const { note, lastReminder } = await api.markReminded(customer.id)
        update((c) => ({
          ...c,
          lastReminder,
          reminders: [note, ...c.reminders.filter((r) => r.id !== pendingNote.id && r.id !== note.id)],
        }))
        if (!quiet) {
          toast.success(`Reminder noted for ${customer.name}`, {
            description: `On ${customer.contact?.name || 'the contact'} in HubSpot · ${formatBalances(customer.balances)}`,
          })
        }
        return { ok: true }
      } catch (error) {
        justReminded.delete(customer.id)
        update(() => before)
        const message = error instanceof Error ? error.message : String(error)
        const code = error instanceof ApiError ? error.code : undefined
        if (!quiet) {
          // HubSpot connected without permission to write notes: reconnecting asks for it again.
          const hubspot = accounts.data?.apps.find((a) => a.integration === 'hubspot')?.account
          const reconnect =
            code === 'missing_scope' && hubspot ? { label: 'Reconnect HubSpot', onClick: () => connect.mutate({ integration: 'hubspot', accountId: hubspot.id, label: 'HubSpot' }) } : undefined
          toast.error(`Couldn't note the reminder for ${customer.name}`, { description: message, duration: 10_000, action: reconnect })
        }
        return { ok: false, message, code }
      } finally {
        setPending(customer.id, false)
      }
    },
    [client, accounts.data, connect, setPending]
  )
}

export interface BulkSummary {
  reminded: Customer[]
  skipped: { customer: Customer; reason: string }[]
  failed: { customer: Customer; message: string }[]
}

// "Remind selected": one note per contact, one at a time, in the order given.
// Customers with no contact, or reminded today, are skipped with the reason.
// So are customers whose reminder notes HubSpot could not read: they may have
// been reminded already, so a person checks them one by one.
export async function remindMany(
  customers: Customer[],
  remind: (customer: Customer) => Promise<RemindResult>,
  onProgress: (done: number, total: number, current: Customer | null) => void = () => {}
): Promise<BulkSummary> {
  const summary: BulkSummary = { reminded: [], skipped: [], failed: [] }
  const todo = customers.filter((c) => {
    const reason = c.historyUnavailable ? 'Reminder history unavailable' : cannotRemind(c)
    if (reason) summary.skipped.push({ customer: c, reason })
    return !reason
  })
  for (const [index, customer] of todo.entries()) {
    onProgress(index, todo.length, customer)
    const result = await remind(customer)
    if (result.ok) summary.reminded.push(customer)
    else summary.failed.push({ customer, message: result.message })
  }
  onProgress(todo.length, todo.length, null)
  return summary
}
