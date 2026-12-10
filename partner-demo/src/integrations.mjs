// The two apps of the sample client, and how their records line up.
// For another client, change the app names and the field readers here.
export const APPS = {
  // HubSpot returns only email, firstname and lastname unless it is asked for
  // more, so the contacts read names the properties the matching needs.
  crm: { integration: 'hubspot', contacts: 'contacts', contactsQuery: { properties: 'email,firstname,lastname,company' } },
  accounting: { integration: 'quickbooks', customers: 'customers', invoices: 'invoices' },
}

const lower = (value) => (typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : null)

// HubSpot contact, as the Proxy API returns it: { id, properties: { email, firstname, lastname, company } }.
export function readHubSpotContact(contact) {
  const p = contact?.properties || {}
  return {
    id: String(contact?.id ?? ''),
    name: [p.firstname, p.lastname].filter(Boolean).join(' ') || p.email || `Contact ${contact?.id}`,
    email: lower(p.email),
    company: lower(p.company),
  }
}

// QuickBooks customer: { Id, DisplayName, CompanyName, PrimaryEmailAddr: { Address } }.
export function readQuickBooksCustomer(customer) {
  return {
    id: String(customer?.Id ?? ''),
    name: customer?.DisplayName || customer?.CompanyName || `Customer ${customer?.Id}`,
    email: lower(customer?.PrimaryEmailAddr?.Address),
    company: lower(customer?.CompanyName) || lower(customer?.DisplayName),
  }
}

// QuickBooks invoice: { Id, DocNumber, Balance, DueDate, CustomerRef: { value, name }, BillEmail: { Address } }.
export function readQuickBooksInvoice(invoice) {
  return {
    id: String(invoice?.Id ?? ''),
    number: invoice?.DocNumber || invoice?.Id,
    balance: Number(invoice?.Balance) || 0,
    dueDate: invoice?.DueDate || null,
    customerId: invoice?.CustomerRef?.value != null ? String(invoice.CustomerRef.value) : null,
    email: lower(invoice?.BillEmail?.Address),
  }
}

// Each CRM contact with the open (unpaid) invoices of the matching
// accounting customer: matched by email, else by company name.
export function contactsWithOpenInvoices({ contacts, customers, invoices }) {
  const customerById = new Map(customers.map((c) => [c.id, c]))
  const open = invoices.filter((i) => i.balance > 0)
  return contacts
    .map((contact) => {
      const matches = open.filter((invoice) => {
        const customer = customerById.get(invoice.customerId)
        if (contact.email && (invoice.email === contact.email || customer?.email === contact.email)) return true
        return Boolean(contact.company && customer?.company === contact.company)
      })
      return { contact, invoices: matches, owed: matches.reduce((sum, i) => sum + i.balance, 0) }
    })
    .filter((row) => row.invoices.length > 0)
    .sort((a, b) => b.owed - a.owed)
}
