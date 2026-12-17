// HubSpot through Truto's Proxy API: contacts, companies, deals and deal
// pipelines, and the three writes the app makes on a click: add a contact,
// add a note, change a deal's stage. The Proxy API returns HubSpot's own shapes.
// Resource names: truto.one/integrations/detail/hubspot (contacts, companies,
// deals, pipelines, notes).

// Each list stops here; the screens say when one reached it.
export const MAX_RECORDS = 2000

// HubSpot's own association types (developers.hubspot.com/docs/guides/api/crm/associations/associations-v4).
export const NOTE_TO_CONTACT = 202
export const NOTE_TO_DEAL = 214

// HubSpot's default deal stages, for when the pipelines cannot be read:
// only these are known to be open or closed.
export const DEFAULT_OPEN_STAGES = new Set(['appointmentscheduled', 'qualifiedtobuy', 'presentationscheduled', 'decisionmakerboughtin', 'contractsent'])
export const DEFAULT_CLOSED_STAGES = new Set(['closedwon', 'closedlost'])

const lower = (value) => (typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : null)
const ids = (record, kind) => [...new Set((record?.associations?.[kind]?.results || []).map((r) => String(r.id)))]

async function list(truto, accountId, resource, query) {
  const { items, more } = await truto.listPages(`/proxy/${resource}`, { integrated_account_id: accountId, limit: 100, ...query }, { max: MAX_RECORDS })
  return { items, capped: more }
}

export async function readContacts(truto, accountId) {
  const { items, capped } = await list(truto, accountId, 'contacts', { properties: 'email,firstname,lastname,company,jobtitle', associations: 'companies' })
  return { contacts: items.map(readContact), capped }
}

export function readContact(record) {
  const p = record?.properties || {}
  const name = [p.firstname, p.lastname].filter(Boolean).join(' ')
  return {
    id: String(record?.id ?? ''),
    name: name || p.email || `Contact ${record?.id}`,
    email: lower(p.email),
    companyName: p.company || null,
    jobTitle: p.jobtitle || null,
    companyIds: ids(record, 'companies'),
  }
}

export async function readCompanies(truto, accountId) {
  const { items, capped } = await list(truto, accountId, 'companies', { properties: 'name,domain' })
  return {
    companies: items.map((r) => ({ id: String(r.id), name: r.properties?.name || `Company ${r.id}`, domain: lower(r.properties?.domain)?.replace(/^www\./, '') || null })),
    capped,
  }
}

export async function readDeals(truto, accountId) {
  const { items, capped } = await list(truto, accountId, 'deals', { properties: 'dealname,dealstage,pipeline,amount,closedate', associations: 'contacts,companies' })
  return {
    deals: items.map((r) => {
      const p = r.properties || {}
      const amount = p.amount === null || p.amount === undefined || p.amount === '' ? null : Number(p.amount)
      return {
        id: String(r.id),
        name: p.dealname || `Deal ${r.id}`,
        stage: p.dealstage || null,
        pipeline: p.pipeline || 'default',
        amount: Number.isFinite(amount) ? amount : null,
        closeDate: p.closedate || null,
        contactIds: ids(r, 'contacts'),
        companyIds: ids(r, 'companies'),
      }
    }),
    capped,
  }
}

// The deal pipelines and their stages: [{ id, label, stages: [{ id, label, isClosed }] }].
// A pipeline listed without its stages is read again by id.
export async function readPipelines(truto, accountId) {
  const query = { integrated_account_id: accountId, object_type: 'deals' }
  const pipelines = await truto.listAll('/proxy/pipelines', query, { max: 100 })
  const out = []
  for (const p of pipelines) {
    const full = Array.isArray(p.stages) ? p : await truto.get(`/proxy/pipelines/${encodeURIComponent(p.id)}`, query)
    out.push({
      id: String(full.id),
      label: full.label || String(full.id),
      stages: [...(full.stages || [])]
        .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0))
        .map((s) => ({ id: String(s.id), label: s.label || String(s.id), isClosed: String(s.metadata?.isClosed) === 'true' })),
    })
  }
  return out
}

// POST /crm/v3/objects/contacts. HubSpot answers 409 CONFLICT when a contact has the email already.
export async function createContact(truto, accountId, { email, firstName, lastName }, idempotencyKey) {
  const record = await truto.post(
    '/proxy/contacts',
    { properties: { email, ...(firstName ? { firstname: firstName } : {}), ...(lastName ? { lastname: lastName } : {}) } },
    { query: { integrated_account_id: accountId }, idempotencyKey }
  )
  return readContact(record)
}

// A note on a contact or a deal. HubSpot needs hs_timestamp.
export async function addNote(truto, accountId, { target, id, text, timestamp }, idempotencyKey) {
  const record = await truto.post(
    '/proxy/notes',
    {
      properties: { hs_note_body: text, hs_timestamp: timestamp },
      associations: [{ to: { id }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: target === 'deal' ? NOTE_TO_DEAL : NOTE_TO_CONTACT }] }],
    },
    { query: { integrated_account_id: accountId }, idempotencyKey }
  )
  return { id: String(record?.id ?? ''), text, at: record?.properties?.hs_timestamp || timestamp }
}

// PATCH /crm/v3/objects/deals/{id}. HubSpot refuses a stage of another pipeline (400 VALIDATION_ERROR).
export async function changeDealStage(truto, accountId, dealId, stage) {
  const record = await truto.patch(
    `/proxy/deals/${encodeURIComponent(dealId)}`,
    { properties: { dealstage: stage } },
    { query: { integrated_account_id: accountId } }
  )
  return record?.properties?.dealstage || stage
}
