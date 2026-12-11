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

// { Id, DocNumber, TotalAmt, Balance, TxnDate, DueDate, CurrencyRef: { value }, CustomerRef: { value } }
export function readQuickBooksInvoice(invoice) {
  return {
    id: String(invoice?.Id ?? ''),
    number: invoice?.DocNumber || String(invoice?.Id ?? ''),
    balance: Number(invoice?.Balance) || 0,
    total: Number(invoice?.TotalAmt) || 0,
    issuedDate: invoice?.TxnDate || null,
    dueDate: invoice?.DueDate || invoice?.TxnDate || null,
    currency: invoice?.CurrencyRef?.value || 'USD',
    customerId: invoice?.CustomerRef?.value != null ? String(invoice.CustomerRef.value) : null,
  }
}
