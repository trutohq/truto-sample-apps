// Zendesk through Truto's Proxy API: tickets and the organizations they
// belong to. Read-only.
import { companyDomain, isoDay, MAX_RECORDS } from './common.mjs'

// Zendesk's ticket statuses that still wait for someone
// (developer.zendesk.com/api-reference/ticketing/tickets/tickets: status is
// "new", "open", "pending", "hold", "solved" or "closed").
const OPEN = new Set(['new', 'open', 'pending', 'hold'])

export async function readZendesk(truto, accountId, { max = MAX_RECORDS } = {}) {
  const query = { integrated_account_id: accountId, limit: 100 }
  const [tickets, organizations] = await Promise.all([
    truto.listAll('/proxy/tickets', query, { max }),
    truto.listAll('/proxy/organizations', query, { max }),
  ])
  return {
    tables: zendeskTables({ tickets, organizations }),
    truncated: [tickets.truncated && 'tickets', organizations.truncated && 'organizations'].filter(Boolean),
  }
}

export function zendeskTables({ tickets, organizations }) {
  const orgRows = organizations.map(organizationRow)
  const byId = new Map(orgRows.map((o) => [o.id, o]))
  return { tickets: tickets.map((t) => ticketRow(t, byId)), organizations: orgRows }
}

// An organization holds a list of domains (`domain_names`); the first one
// that names a company is the one used to join. Free email domains are left out.
export function organizationRow(org) {
  const domains = Array.isArray(org?.domain_names) ? org.domain_names : []
  return {
    id: String(org?.id ?? ''),
    name: org?.name || null,
    company_domain: domains.map(companyDomain).find(Boolean) || null,
    domain_names: domains.join(', ') || null,
  }
}

export function ticketRow(ticket, orgById = new Map()) {
  const orgId = ticket?.organization_id === null || ticket?.organization_id === undefined ? null : String(ticket.organization_id)
  const org = orgId ? orgById.get(orgId) : null
  return {
    id: String(ticket?.id ?? ''),
    subject: ticket?.subject || null,
    status: ticket?.status || null,
    is_open: OPEN.has(ticket?.status),
    priority: ticket?.priority || null,
    organization_id: orgId,
    organization_name: org?.name || null,
    company_domain: org?.company_domain || null,
    created_date: isoDay(ticket?.created_at),
    updated_date: isoDay(ticket?.updated_at),
  }
}
