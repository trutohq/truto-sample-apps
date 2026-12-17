// Salesforce through Truto's Proxy API (truto.one/integrations/detail/salesforce):
// reads with SOQL through the `query` resource (list, `q`), writes through
// `opportunities` (update) and `contacts` (create). The Proxy API passes
// Salesforce's own shapes on: Amount a number, CloseDate "YYYY-MM-DD".
//
// Truto's Salesforce resources have no OpportunityContactRole, so a new
// contact goes on the deal's account, and the change says so. Salesforce
// needs a LastName for a contact.
import { normalize } from './fields.mjs'

export const MAX_RECORDS = 2000

// "https://www.acme.com/about" → "acme.com"
export function domainOfWebsite(website) {
  if (typeof website !== 'string' || !website.trim()) return null
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(website.trim()) ? website.trim() : `https://${website.trim()}`)
    return url.hostname.toLowerCase().replace(/^www\./, '') || null
  } catch {
    return null
  }
}

export function readOpportunity(r) {
  return {
    id: String(r?.Id ?? ''),
    name: r?.Name || `Opportunity ${r?.Id}`,
    pipeline: 'default',
    stage: normalize.stage(r?.StageName),
    amount: normalize.amount(r?.Amount),
    closeDate: normalize.closeDate(r?.CloseDate),
    nextStep: normalize.nextStep(r?.NextStep),
    lastActivity: r?.LastModifiedDate || null,
    contactIds: [],
    accountId: r?.AccountId ? String(r.AccountId) : null,
    accountName: r?.Account?.Name || null,
    domains: [domainOfWebsite(r?.Account?.Website)].filter(Boolean),
  }
}

export function createSalesforce(truto, accountId) {
  const query = (extra) => ({ integrated_account_id: accountId, ...extra })
  const soql = (q, max = MAX_RECORDS) => truto.listPages('/proxy/query', query({ q }), { max })

  return {
    app: 'salesforce',
    label: 'Salesforce',
    // A new contact goes on the deal's account, not on the deal.
    contactsOnDeal: false,
    needsLastName: true,

    async readDeals() {
      const { items, more } = await soql(
        'SELECT Id, Name, StageName, Amount, CloseDate, NextStep, AccountId, Account.Name, Account.Website, LastModifiedDate FROM Opportunity ORDER BY LastModifiedDate DESC'
      )
      return { deals: items.map(readOpportunity), capped: more }
    },

    async readContacts() {
      const { items, more } = await soql('SELECT Id, FirstName, LastName, Email, AccountId FROM Contact WHERE Email != null')
      return {
        contacts: items.map((r) => ({
          id: String(r.Id),
          email: typeof r.Email === 'string' ? r.Email.trim().toLowerCase() : null,
          name: [r.FirstName, r.LastName].filter(Boolean).join(' ') || r.Email,
          dealIds: [],
          accountId: r.AccountId ? String(r.AccountId) : null,
        })),
        capped: more,
      }
    },

    // Salesforce has one list of stages for all opportunities.
    async readStages() {
      const { items } = await soql('SELECT ApiName, MasterLabel, IsClosed, SortOrder FROM OpportunityStage WHERE IsActive = true ORDER BY SortOrder', 200)
      return [{ id: 'default', label: 'Stages', stages: items.map((s) => ({ id: String(s.ApiName), label: s.MasterLabel || String(s.ApiName), isClosed: s.IsClosed === true })) }]
    },

    async readDeal(dealId) {
      return readOpportunity(await truto.get(`/proxy/opportunities/${encodeURIComponent(dealId)}`, query()))
    },

    // PATCH /sobjects/Opportunity/{id}, all fields in one call. Salesforce answers 204 with no body.
    async updateDeal(dealId, fields, idempotencyKey) {
      const body = {}
      if ('stage' in fields) body.StageName = fields.stage
      if ('amount' in fields) body.Amount = fields.amount
      if ('closeDate' in fields) body.CloseDate = fields.closeDate
      if ('nextStep' in fields) body.NextStep = fields.nextStep
      await truto.patch(`/proxy/opportunities/${encodeURIComponent(dealId)}`, body, { query: query(), idempotencyKey })
      return null
    },

    // POST /sobjects/Contact on the deal's account.
    async createContact(deal, person, idempotencyKey) {
      const record = await truto.post(
        '/proxy/contacts',
        {
          Email: person.email,
          LastName: person.lastName,
          ...(person.firstName ? { FirstName: person.firstName } : {}),
          ...(deal.accountId ? { AccountId: deal.accountId } : {}),
        },
        { query: query(), idempotencyKey }
      )
      return { id: String(record?.id ?? record?.Id ?? '') }
    },
  }
}
