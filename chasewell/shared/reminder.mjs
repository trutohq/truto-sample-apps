// The reminder email and the HubSpot note that records it.
import { formatBalances, formatDate, formatMoney, plainAmount, roundMoney } from './format.mjs'

// The tone follows the oldest overdue invoice: friendly up to 30 days late,
// firm from 31 to 60 days, a final notice after 60.
export function toneOf(maxDaysOverdue) {
  if (maxDaysOverdue <= 30) return 'friendly'
  if (maxDaysOverdue <= 60) return 'firm'
  return 'final'
}

export const TONE_LABEL = { friendly: 'Friendly', firm: 'Firm', final: 'Final notice' }

function invoiceLine(invoice) {
  const due = formatDate(invoice.dueDate)
  const when =
    invoice.daysOverdue > 0
      ? `due ${due}, ${invoice.daysOverdue} ${invoice.daysOverdue === 1 ? 'day' : 'days'} overdue`
      : `due ${due}`
  const what = invoice.summary ? ` for ${invoice.summary}` : ''
  return `- Invoice #${invoice.number}${what}: ${formatMoney(invoice.balance, invoice.currency)} (${when})`
}

export const TONES = ['friendly', 'firm', 'final']

const daysText = (days) => `${days} ${days === 1 ? 'day' : 'days'}`

// The final notice states the oldest invoice's real age, never a fixed one:
// the tone can be picked for any customer, however late.
function finalOpening({ one, sender, maxDays }) {
  if (one) return maxDays > 0 ? `This invoice from ${sender} is now ${daysText(maxDays)} overdue and still unpaid:` : `This invoice from ${sender} is still unpaid:`
  return maxDays > 0 ? `These invoices from ${sender} are still unpaid. The oldest is now ${daysText(maxDays)} overdue:` : `These invoices from ${sender} are still unpaid:`
}

// { tone, suggested, subject, body } of a reminder to `customer` from `sender`
// (the business that sends it). The tone follows the oldest invoice unless
// `tone` picks another. Only the email changes with it: the HubSpot note
// (reminderNoteText) and its idempotency key never read the tone.
export function reminderEmail({ customer, invoices, sender, tone: chosen }) {
  const maxDays = Math.max(0, ...invoices.map((i) => i.daysOverdue))
  const suggested = toneOf(maxDays)
  const tone = TONES.includes(chosen) ? chosen : suggested
  // The total due in each currency the invoices are in, never one sum of
  // amounts in different currencies: "€1,000.00 and $200.00".
  const amount = totalDue(invoices)
  const greeting = `Hi ${customer.firstName || customer.name},`
  const lines = invoices.map(invoiceLine).join('\n')
  const one = invoices.length === 1
  const these = one ? 'this invoice' : 'these invoices'

  const text = {
    friendly: {
      subject: `A friendly reminder: ${amount} to ${sender}`,
      opening: `I hope all is well. This is a quick reminder that ${these} from ${sender} ${one ? 'is' : 'are'} still open:`,
      ask: `If you have already paid, thank you, and please ignore this email. If not, could you let me know when we can expect payment?`,
      close: 'Thank you,',
    },
    firm: {
      subject: `Overdue: ${amount} to ${sender}`,
      opening: `Our records show that ${these} from ${sender} ${one ? 'is' : 'are'} now overdue:`,
      ask: `Please arrange payment this week, or reply to let me know when it will be paid. If there is a problem with ${one ? 'the invoice' : 'any of them'}, tell me and I will help sort it out.`,
      close: 'Kind regards,',
    },
    final: {
      subject: `Final notice: ${amount} ${maxDays > 0 ? 'overdue' : 'due'} to ${sender}`,
      opening: finalOpening({ one, sender, maxDays }),
      ask: `Please pay the full amount within 7 days of this email. If we do not hear from you by then, we will have to pause further orders on your account. If you have already paid, please send me the payment details so I can match it.`,
      close: 'Regards,',
    },
  }[tone]

  const body = [greeting, '', text.opening, '', lines, '', `Total due: ${amount}`, '', text.ask, '', text.close, sender, 'Accounts team'].join(
    '\n'
  )
  return { tone, suggested, subject: text.subject, body }
}

export function totalDue(invoices) {
  const totals = new Map()
  for (const i of invoices) totals.set(i.currency || 'USD', (totals.get(i.currency || 'USD') || 0) + i.balance)
  return formatBalances([...totals].map(([currency, owed]) => ({ currency, owed: roundMoney(owed, currency) })))
}

export const REMINDER_PREFIX = 'Payment reminder sent on'

// The note written on the HubSpot contact by "Mark as reminded":
// "Payment reminder sent on 11 Dec 2026 for invoice #1015 (954.75 USD)":
// each amount with its currency's code and decimals (yen: "(1200 JPY)").
export function reminderNoteText({ date, invoices }) {
  const list = invoices.map((i) => `#${i.number} (${plainAmount(i.balance, i.currency)} ${i.currency || 'USD'})`).join(', ')
  return `${REMINDER_PREFIX} ${formatDate(date)} for ${invoices.length === 1 ? 'invoice' : 'invoices'} ${list}`
}

// HubSpot keeps a note body as HTML once someone edits it in HubSpot.
export function plainNoteText(body) {
  return String(body || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

export function isReminderNote(body) {
  return plainNoteText(body).startsWith(REMINDER_PREFIX)
}
