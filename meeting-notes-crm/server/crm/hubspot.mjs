// HubSpot through Truto's Proxy API (truto.one/integrations/detail/hubspot:
// contacts, companies, deals, pipelines). The Proxy API passes HubSpot's own
// shapes on: properties are strings, amount "12000", closedate an ISO datetime.
import { normalize } from './fields.mjs'

export const MAX_RECORDS = 2000
// HubSpot's own association type for contact to deal
// (developers.hubspot.com/docs/guides/api/crm/associations/associations-v4).
export const CONTACT_TO_DEAL = 4
const DEAL_PROPERTIES = 'dealname,dealstage,pipeline,amount,closedate,hs_next_step,hs_lastmodifieddate'

const lower = (value) => (typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : null)
const ids = (record, kind) => [...new Set((record?.associations?.[kind]?.results || []).map((r) => String(r.id)))]

export function readDealRecord(record) {
  const p = record?.properties || {}
  return {
    id: String(record?.id ?? ''),
    name: p.dealname || `Deal ${record?.id}`,
    pipeline: p.pipeline || 'default',
    stage: normalize.stage(p.dealstage),
    amount: normalize.amount(p.amount),
    closeDate: normalize.closeDate(p.closedate),
    nextStep: normalize.nextStep(p.hs_next_step),
    lastActivity: p.hs_lastmodifieddate || null,
    contactIds: ids(record, 'contacts'),
    companyIds: ids(record, 'companies'),
    accountId: null,
    accountName: null,
  }
}

export function createHubspot(truto, accountId) {
  const query = (extra) => ({ integrated_account_id: accountId, ...extra })
  const list = (resource, extra) => truto.listPages(`/proxy/${resource}`, query({ limit: 100, ...extra }), { max: MAX_RECORDS })

  return {
    app: 'hubspot',
    label: 'HubSpot',
    // A new contact is linked to the deal itself.
    contactsOnDeal: true,
    needsLastName: false,

    // Each deal with the web domains of its companies.
    async readDeals() {
      const [deals, companies] = await Promise.all([list('deals', { properties: DEAL_PROPERTIES, associations: 'contacts,companies' }), list('companies', { properties: 'name,domain' })])
      const byId = new Map(companies.items.map((c) => [String(c.id), c.properties || {}]))
      return {
        deals: deals.items.map((r) => {
          const deal = readDealRecord(r)
          const own = deal.companyIds.map((id) => byId.get(id)).filter(Boolean)
          return {
            ...deal,
            accountName: own[0]?.name || null,
            domains: own.map((c) => lower(c.domain)?.replace(/^www\./, '')).filter(Boolean),
          }
        }),
        capped: deals.more || companies.more,
      }
    },

    async readContacts() {
      const { items, more } = await list('contacts', { properties: 'email,firstname,lastname', associations: 'deals' })
      return {
        contacts: items.map((r) => {
          const p = r.properties || {}
          return {
            id: String(r.id),
            email: lower(p.email),
            name: [p.firstname, p.lastname].filter(Boolean).join(' ') || p.email || `Contact ${r.id}`,
            dealIds: ids(r, 'deals'),
            accountId: null,
          }
        }),
        capped: more,
      }
    },

    // The deal pipelines and their stages: [{ id, label, stages: [{ id, label, isClosed }] }].
    async readStages() {
      const pipelines = await truto.listAll('/proxy/pipelines', query({ object_type: 'deals' }), { max: 100 })
      const out = []
      for (const p of pipelines) {
        const full = Array.isArray(p.stages) ? p : await truto.get(`/proxy/pipelines/${encodeURIComponent(p.id)}`, query({ object_type: 'deals' }))
        out.push({
          id: String(full.id),
          label: full.label || String(full.id),
          stages: [...(full.stages || [])]
            .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
            .map((s) => ({ id: String(s.id), label: s.label || String(s.id), isClosed: String(s.metadata?.isClosed) === 'true' })),
        })
      }
      return out
    },

    async readDeal(dealId) {
      return readDealRecord(await truto.get(`/proxy/deals/${encodeURIComponent(dealId)}`, query({ properties: DEAL_PROPERTIES })))
    },

    // PATCH /crm/v3/objects/deals/{id}, all fields in one call.
    async updateDeal(dealId, fields, idempotencyKey) {
      const properties = {}
      if ('stage' in fields) properties.dealstage = fields.stage
      if ('amount' in fields) properties.amount = String(fields.amount)
      if ('closeDate' in fields) properties.closedate = `${fields.closeDate}T00:00:00.000Z`
      if ('nextStep' in fields) properties.hs_next_step = fields.nextStep
      const record = await truto.patch(`/proxy/deals/${encodeURIComponent(dealId)}`, { properties }, { query: query(), idempotencyKey })
      return readDealRecord(record)
    },

    // POST /crm/v3/objects/contacts, linked to the deal. HubSpot answers 409
    // CONFLICT when a contact has the email already.
    async createContact(deal, person, idempotencyKey) {
      const record = await truto.post(
        '/proxy/contacts',
        {
          properties: {
            email: person.email,
            ...(person.firstName ? { firstname: person.firstName } : {}),
            ...(person.lastName ? { lastname: person.lastName } : {}),
          },
          associations: [{ to: { id: deal.id }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: CONTACT_TO_DEAL }] }],
        },
        { query: query(), idempotencyKey }
      )
      return { id: String(record?.id ?? '') }
    },
  }
}
