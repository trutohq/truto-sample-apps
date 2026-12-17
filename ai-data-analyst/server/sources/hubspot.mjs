// HubSpot through Truto's Proxy API: deals, the companies they belong to, and
// the deal pipelines (for stage names and order). Read-only.
import { companyDomain, daysBetween, isoDay, MAX_RECORDS, num } from './common.mjs'

// HubSpot returns only a few default properties unless the call names them,
// and no associations unless `associations` names them
// (developers.hubspot.com/docs/api/crm/deals, "Retrieve deals").
// hs_v2_date_entered_current_stage, hs_is_closed and hs_is_closed_won are
// HubSpot's own calculated deal properties
// (knowledge.hubspot.com/properties/hubspots-default-deal-properties).
export const DEAL_PROPERTIES = [
  'dealname',
  'amount',
  'dealstage',
  'pipeline',
  'closedate',
  'createdate',
  'hs_lastmodifieddate',
  'hs_is_closed',
  'hs_is_closed_won',
  'hs_v2_date_entered_current_stage',
].join(',')
export const COMPANY_PROPERTIES = 'name,domain'

export async function readHubSpot(truto, accountId, { today, max = MAX_RECORDS } = {}) {
  const query = { integrated_account_id: accountId, limit: 100 }
  const [deals, companies, pipelines] = await Promise.all([
    truto.listAll('/proxy/deals', { ...query, properties: DEAL_PROPERTIES, associations: 'companies' }, { max }),
    truto.listAll('/proxy/companies', { ...query, properties: COMPANY_PROPERTIES }, { max }),
    truto.listAll('/proxy/pipelines', { integrated_account_id: accountId, object_type: 'deals' }, { max: 100 }),
  ])
  return {
    tables: hubspotTables({ deals, companies, pipelines, today }),
    truncated: [deals.truncated && 'deals', companies.truncated && 'companies'].filter(Boolean),
  }
}

// HubSpot's records turned into flat rows.
export function hubspotTables({ deals, companies, pipelines, today }) {
  const companyRows = companies.map(companyRow)
  const companyById = new Map(companyRows.map((c) => [c.id, c]))
  // Stage id → { label, order, closed }, across every deal pipeline.
  const stages = new Map()
  const pipelineLabels = new Map()
  for (const pipeline of pipelines || []) {
    pipelineLabels.set(String(pipeline.id), pipeline.label || String(pipeline.id))
    for (const stage of pipeline.stages || []) {
      stages.set(String(stage.id), {
        label: stage.label || String(stage.id),
        order: Number(stage.displayOrder ?? 0),
        closed: stage.metadata?.isClosed === 'true' || stage.metadata?.isClosed === true,
      })
    }
  }
  return { deals: deals.map((d) => dealRow(d, { companyById, stages, pipelineLabels, today })), companies: companyRows }
}

export function companyRow(company) {
  const p = company?.properties || {}
  return { id: String(company?.id ?? ''), name: p.name || null, company_domain: companyDomain(p.domain) }
}

export function dealRow(deal, { companyById = new Map(), stages = new Map(), pipelineLabels = new Map(), today } = {}) {
  const p = deal?.properties || {}
  const stage = stages.get(String(p.dealstage))
  const companyId = deal?.associations?.companies?.results?.[0]?.id
  const company = companyId ? companyById.get(String(companyId)) : null
  // Closed comes from HubSpot's own flag; without it, from the stage's metadata.
  const closed = p.hs_is_closed !== undefined && p.hs_is_closed !== null ? p.hs_is_closed === 'true' : Boolean(stage?.closed)
  // When the deal entered its stage; HubSpot's last change of the deal when that is missing.
  const entered = isoDay(p.hs_v2_date_entered_current_stage) || isoDay(p.hs_lastmodifieddate)
  return {
    id: String(deal?.id ?? ''),
    name: p.dealname || null,
    amount: num(p.amount),
    stage: stage?.label || p.dealstage || null,
    stage_order: stage ? stage.order : null,
    pipeline: pipelineLabels.get(String(p.pipeline)) || p.pipeline || null,
    is_closed: closed,
    is_won: p.hs_is_closed_won === 'true',
    created_date: isoDay(p.createdate || deal?.createdAt),
    close_date: isoDay(p.closedate),
    stage_entered_date: entered,
    days_in_stage: daysBetween(entered, today),
    company_id: companyId ? String(companyId) : null,
    company_name: company?.name || null,
    company_domain: company?.company_domain || null,
  }
}
