import type { Customer } from '@/lib/api'
import { cn } from '@/lib/utils'
import { formatMoney } from '../../shared/format.mjs'

type Key = 'owed' | 'overdue'

// What a customer owes, for table cells and list rows: one amount per
// currency, one per line, right-aligned (sentences use formatBalances' "and").
export function Amounts({ customer, home, amount = 'owed', className }: { customer: Customer; home: string | null; amount?: Key; className?: string }) {
  const shown = customer.balances.filter((b) => b[amount] > 0)
  const lines = shown.length ? shown : customer.balances.slice(0, 1)
  return (
    <span className={cn('tabular inline-flex flex-col items-end', className)} title={homeValueTitle(customer, home, amount) || undefined}>
      {lines.map((b) => (
        <span key={b.currency} className="whitespace-nowrap">
          {formatMoney(b[amount], b.currency)}
        </span>
      ))}
    </span>
  )
}

// Why a customer in another currency sits where it does in a list sorted by
// value: "≈ $5,070.00 at QuickBooks' exchange rate". Null when it owes only
// in the home currency.
export function homeValueTitle(customer: Customer, home: string | null, amount: Key = 'owed') {
  const invoices = customer.invoices.filter((i) => (amount === 'overdue' ? i.daysOverdue > 0 : true))
  if (invoices.every((i) => i.currency === home)) return null
  const unconverted = invoices.some((i) => i.homeBalance === null)
  const value = customer[amount]
  if (unconverted && value === 0) return "Listed last and not in the totals: QuickBooks has no exchange rate for this customer's invoices."
  const approx = `≈ ${formatMoney(value, home)} at QuickBooks' exchange rate`
  return unconverted ? `${approx}, leaving out invoices QuickBooks has no exchange rate for.` : `${approx}.`
}
