// QuickBooks Online through Truto's Proxy API: customers and invoices,
// in QuickBooks' own shapes.
import { MAX_RECORDS } from './hubspot.mjs'

const read = (truto, accountId, resource) =>
  truto.listAll(`/proxy/${resource}`, { integrated_account_id: accountId, limit: 100 }, { max: MAX_RECORDS })

export const readCustomers = (truto, accountId) => read(truto, accountId, 'customers')
export const readInvoices = (truto, accountId) => read(truto, accountId, 'invoices')

const lower = (value) => (typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : null)

// { Id, DisplayName, CompanyName, PrimaryEmailAddr: { Address }, PrimaryPhone: { FreeFormNumber } }
export function readQuickBooksCustomer(customer) {
  return {
    id: String(customer?.Id ?? ''),
    name: customer?.DisplayName || customer?.CompanyName || `Customer ${customer?.Id}`,
    company: customer?.CompanyName || null,
    email: lower(customer?.PrimaryEmailAddr?.Address),
    phone: customer?.PrimaryPhone?.FreeFormNumber || null,
  }
}

const text = (value) => (typeof value === 'string' && value.trim() ? value.trim().replace(/\s+/g, ' ') : null)

// What one invoice line was for. QuickBooks' Line types (Intuit's Invoice
// reference): SalesItemLineDetail (an item sold), GroupLineDetail (a bundle,
// with its own inner lines), DescriptionOnly (a text line), and
// SubTotalLineDetail and DiscountLineDetail, which say nothing about what was
// sold and are skipped.
function lineItems(line) {
  switch (line?.DetailType) {
    case 'SalesItemLineDetail':
      return [text(line.Description) || text(line.SalesItemLineDetail?.ItemRef?.name)]
    case 'GroupLineDetail': {
      const group = line.GroupLineDetail
      const name = text(group?.GroupItemRef?.name) || text(line.Description)
      return name ? [name] : (group?.Line || []).flatMap(lineItems)
    }
    case 'DescriptionOnly':
      return [text(line.Description)]
    default:
      return []
  }
}

// A short summary of what an invoice was for, such as "Zirconia crowns (4
// units)" or "Clear aligners, Impression trays and 1 more"; null when its
// lines say nothing.
export function invoiceSummary(lines) {
  const items = [...new Set((Array.isArray(lines) ? lines : []).flatMap(lineItems).filter(Boolean))]
  const short = (s) => (s.length > 60 ? `${s.slice(0, 59)}…` : s)
  if (items.length === 0) return null
  if (items.length <= 2) return items.map(short).join(' and ')
  return `${short(items[0])}, ${short(items[1])} and ${items.length - 2} more`
}

// { Id, DocNumber, TotalAmt, Balance, TxnDate, DueDate, CurrencyRef: { value }, CustomerRef: { value }, Line: [...], MetaData: { LastUpdatedTime } }
const finiteNumber = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value))
const positiveNumber = (value) => {
  const n = finiteNumber(value)
  return n > 0 ? n : null
}

export function readQuickBooksInvoice(invoice) {
  return {
    id: String(invoice?.Id ?? ''),
    number: invoice?.DocNumber || String(invoice?.Id ?? ''),
    summary: invoiceSummary(invoice?.Line),
    balance: Number(invoice?.Balance) || 0,
    total: Number(invoice?.TotalAmt) || 0,
    issuedDate: invoice?.TxnDate || null,
    dueDate: invoice?.DueDate || invoice?.TxnDate || null,
    // When the invoice last changed; the Overview's trend uses it as the day it was paid.
    updatedAt: invoice?.MetaData?.LastUpdatedTime || null,
    // The currency of every amount on the invoice (Intuit: CurrencyRef).
    currency: invoice?.CurrencyRef?.value || 'USD',
    // With multicurrency on, QuickBooks keeps the rate (home-currency units
    // for one unit of the invoice's currency) and the invoice's balance and
    // total in the home currency. A single-currency company has none of them.
    exchangeRate: positiveNumber(invoice?.ExchangeRate),
    homeBalance: finiteNumber(invoice?.HomeBalance),
    homeTotal: finiteNumber(invoice?.HomeTotalAmt),
    customerId: invoice?.CustomerRef?.value != null ? String(invoice.CustomerRef.value) : null,
  }
}
