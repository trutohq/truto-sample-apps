// Made-up sample data for the tests and `npm run demo`: a week of a sales
// rep's calendar, and the same deals in HubSpot and in Salesforce, in each
// app's own shapes. Every person and company is invented.
//
// The rep is Sam Carter at Relaybase (relaybase.io). Of the calendar's events
// in the past 7 days, six had someone from outside: Acme, Brightwave (two),
// Cedar & Pine (matched by domain only), Fjord Freight (two deals, one
// closed) and Juniper Labs (no deal). The others are internal, cancelled,
// declined, still to come or older than 7 days.

export const TENANT_ID = 'sales-rep'
export const SELF = 'sam.carter@relaybase.io'
const HOUR = 3_600_000
const DAY = 24 * HOUR

export const ACCOUNT_IDS = {
  googlecalendar: 'ia-calendar-0001',
  hubspot: 'ia-hubspot-0001',
  salesforce: 'ia-salesforce-0001',
}

const me = { email: SELF, displayName: 'Sam Carter', self: true, responseStatus: 'accepted' }
const guest = (email, displayName, responseStatus = 'accepted') => ({ email, displayName, responseStatus })

// Google Calendar events (developers.google.com/calendar/api/v3/reference/events).
export function seedEvents(now) {
  // `daysAgo` days before `now`, at `hour` UTC.
  const at = (daysAgo, hour) => {
    const d = new Date(now - daysAgo * DAY)
    d.setUTCHours(hour, 0, 0, 0)
    return d.getTime()
  }
  const event = (id, summary, start, minutes, attendees, extra = {}) => ({
    kind: 'calendar#event',
    id,
    status: 'confirmed',
    summary,
    organizer: { email: SELF, self: true },
    creator: { email: SELF, self: true },
    start: { dateTime: new Date(start).toISOString(), timeZone: 'UTC' },
    end: { dateTime: new Date(start + minutes * 60_000).toISOString(), timeZone: 'UTC' },
    attendees: [me, ...attendees],
    ...extra,
  })
  return [
    event('ev-acme-pricing', 'Acme Logistics pricing call', at(1, 15), 45, [guest('dana.reyes@acmelogistics.com', 'Dana Reyes')]),
    event('ev-brightwave-demo', 'Brightwave Health demo', at(2, 16), 60, [
      guest('tom.okafor@brightwave.health', 'Tom Okafor'),
      guest('ines.duarte@brightwave.health', 'Ines Duarte'),
      guest('alex.kim@relaybase.io', 'Alex Kim'),
    ]),
    event('ev-brightwave-security', 'Brightwave security Q&A', at(1, 10), 30, [guest('ines.duarte@brightwave.health', 'Ines Duarte')]),
    event('ev-cedarpine-intro', 'Intro with Cedar & Pine', at(5, 10), 30, [guest('maya@cedarpine.co', 'Maya Lindqvist')]),
    event('ev-fjord-oslo', 'Fjord Freight: Oslo office', at(6, 9), 45, [guest('lars.berg@fjordfreight.no', 'Lars Berg')]),
    event('ev-juniper-coffee', 'Coffee with Juniper Labs', at(4, 12), 30, [guest('ollie@juniperlabs.dev', 'Ollie Grant')]),
    // Internal: everyone is from relaybase.io.
    event('ev-pipeline-review', 'Weekly pipeline review', at(2, 9), 30, [guest('alex.kim@relaybase.io', 'Alex Kim'), guest('jo.lee@relaybase.io', 'Jo Lee')]),
    // Cancelled.
    event('ev-globex-checkin', 'Globex check-in', at(3, 14), 30, [guest('hank.scorpio@globex.example', 'Hank Scorpio')], { status: 'cancelled' }),
    // The only guest declined.
    event('ev-harbor-followup', 'Harbor Analytics follow-up', at(7, 13) + HOUR, 30, [guest('nora@harboranalytics.com', 'Nora Patel', 'declined')]),
    // Still to come, later today.
    event('ev-acme-kickoff', 'Acme Logistics kickoff prep', now + 6 * HOUR, 30, [guest('dana.reyes@acmelogistics.com', 'Dana Reyes')]),
    // Older than 7 days.
    event('ev-fjord-pilot-review', 'Fjord Freight pilot review', at(15, 9), 30, [guest('lars.berg@fjordfreight.no', 'Lars Berg')]),
  ]
}

// HubSpot's default deal pipeline (CRM pipelines API): metadata values are strings.
export function seedPipelines() {
  const stage = (id, label, displayOrder, probability, isClosed = false) => ({ id, label, displayOrder, metadata: { probability: String(probability), isClosed: String(isClosed) } })
  return [
    {
      id: 'default',
      label: 'Sales Pipeline',
      displayOrder: 0,
      stages: [
        stage('appointmentscheduled', 'Appointment Scheduled', 0, 0.2),
        stage('qualifiedtobuy', 'Qualified To Buy', 1, 0.4),
        stage('presentationscheduled', 'Presentation Scheduled', 2, 0.6),
        stage('decisionmakerboughtin', 'Decision Maker Bought-In', 3, 0.8),
        stage('contractsent', 'Contract Sent', 4, 0.9),
        stage('closedwon', 'Closed Won', 5, 1, true),
        stage('closedlost', 'Closed Lost', 6, 0, true),
      ],
    },
  ]
}

const assoc = (type, ids) => ({ results: ids.map((id) => ({ id, type })) })

// HubSpot CRM objects: every property is a string; amount like "24000",
// closedate an ISO datetime (HubSpot keeps a time of day with it).
export function seedHubspot(now) {
  const iso = (ms) => new Date(ms).toISOString()
  const company = (id, name, domain) => ({ id, properties: { name, domain } })
  const contact = (id, firstname, lastname, email, companyId, dealIds) => ({
    id,
    properties: { firstname, lastname, email },
    associations: { companies: assoc('contact_to_company', [companyId]), deals: assoc('contact_to_deal', dealIds) },
  })
  const deal = (id, dealname, dealstage, amount, closedate, next, modifiedDaysAgo, contactIds, companyIds) => ({
    id,
    properties: { dealname, dealstage, pipeline: 'default', amount, closedate, hs_next_step: next, hs_lastmodifieddate: iso(now - modifiedDaysAgo * DAY) },
    associations: { contacts: assoc('deal_to_contact', contactIds), companies: assoc('deal_to_company', companyIds) },
  })
  return {
    companies: [
      company('101', 'Acme Logistics', 'acmelogistics.com'),
      company('102', 'Brightwave Health', 'brightwave.health'),
      company('103', 'Cedar & Pine Studios', 'www.cedarpine.co'),
      company('104', 'Fjord Freight', 'fjordfreight.no'),
      company('105', 'Globex', 'globex.example'),
    ],
    contacts: [
      contact('201', 'Dana', 'Reyes', 'dana.reyes@acmelogistics.com', '101', ['301']),
      contact('202', 'Tom', 'Okafor', 'tom.okafor@brightwave.health', '102', ['302']),
      contact('203', 'Lars', 'Berg', 'lars.berg@fjordfreight.no', '104', ['304', '305']),
      contact('204', 'Hank', 'Scorpio', 'hank.scorpio@globex.example', '105', ['306']),
    ],
    deals: [
      deal('301', 'Acme Logistics: 50 seats', 'presentationscheduled', '24000', '2027-01-31T17:00:00.000Z', 'Send the pricing sheet', 3, ['201'], ['101']),
      deal('302', 'Brightwave Health: clinic rollout', 'presentationscheduled', '48000.00', '2027-02-26T17:00:00.000Z', 'Run the product demo', 4, ['202'], ['102']),
      deal('303', 'Cedar & Pine: starter plan', 'appointmentscheduled', '', null, '', 9, [], ['103']),
      deal('304', 'Fjord Freight: Oslo office', 'contractsent', '36000', '2027-01-29T17:00:00.000Z', 'Wait for procurement', 7, ['203'], ['104']),
      deal('305', 'Fjord Freight: pilot', 'closedwon', '6000', '2026-10-15T17:00:00.000Z', '', 60, ['203'], ['104']),
      deal('306', 'Globex: renewal', 'qualifiedtobuy', '15000', '2027-03-15T17:00:00.000Z', 'Book the renewal call', 20, ['204'], ['105']),
    ],
    pipelines: seedPipelines(),
  }
}

// Salesforce's standard opportunity stages (OpportunityStage).
export function seedSalesforceStages() {
  const stage = (ApiName, SortOrder, IsClosed = false) => ({ attributes: { type: 'OpportunityStage' }, ApiName, MasterLabel: ApiName, IsActive: true, IsClosed, SortOrder })
  return [
    stage('Prospecting', 1),
    stage('Qualification', 2),
    stage('Needs Analysis', 3),
    stage('Value Proposition', 4),
    stage('Id. Decision Makers', 5),
    stage('Perception Analysis', 6),
    stage('Proposal/Price Quote', 7),
    stage('Negotiation/Review', 8),
    stage('Closed Won', 9, true),
    stage('Closed Lost', 10, true),
  ]
}

// Salesforce records: Amount a number, CloseDate "YYYY-MM-DD".
export function seedSalesforce(now) {
  const iso = (ms) => new Date(ms).toISOString().replace('Z', '+0000')
  const account = (Id, Name, Website) => ({ attributes: { type: 'Account' }, Id, Name, Website })
  const contact = (Id, FirstName, LastName, Email, AccountId) => ({ attributes: { type: 'Contact' }, Id, FirstName, LastName, Email, AccountId })
  const opp = (Id, Name, StageName, Amount, CloseDate, NextStep, modifiedDaysAgo, AccountId) => ({
    attributes: { type: 'Opportunity' },
    Id,
    Name,
    StageName,
    Amount,
    CloseDate,
    NextStep,
    AccountId,
    LastModifiedDate: iso(now - modifiedDaysAgo * DAY),
  })
  return {
    accounts: [
      account('001A00000000001AAA', 'Acme Logistics', 'https://acmelogistics.com'),
      account('001A00000000002AAA', 'Brightwave Health', 'brightwave.health'),
      account('001A00000000003AAA', 'Cedar & Pine Studios', 'http://www.cedarpine.co/'),
      account('001A00000000004AAA', 'Fjord Freight', 'https://fjordfreight.no'),
      account('001A00000000005AAA', 'Globex', 'https://globex.example'),
    ],
    contacts: [
      contact('003A00000000001AAA', 'Dana', 'Reyes', 'dana.reyes@acmelogistics.com', '001A00000000001AAA'),
      contact('003A00000000002AAA', 'Tom', 'Okafor', 'tom.okafor@brightwave.health', '001A00000000002AAA'),
      contact('003A00000000003AAA', 'Lars', 'Berg', 'lars.berg@fjordfreight.no', '001A00000000004AAA'),
      contact('003A00000000004AAA', 'Hank', 'Scorpio', 'hank.scorpio@globex.example', '001A00000000005AAA'),
    ],
    opportunities: [
      opp('006A00000000001AAA', 'Acme Logistics: 50 seats', 'Value Proposition', 24000, '2027-01-31', 'Send the pricing sheet', 3, '001A00000000001AAA'),
      opp('006A00000000002AAA', 'Brightwave Health: clinic rollout', 'Value Proposition', 48000, '2027-02-26', 'Run the product demo', 4, '001A00000000002AAA'),
      opp('006A00000000003AAA', 'Cedar & Pine: starter plan', 'Prospecting', null, '2027-03-31', null, 9, '001A00000000003AAA'),
      opp('006A00000000004AAA', 'Fjord Freight: Oslo office', 'Negotiation/Review', 36000, '2027-01-29', 'Wait for procurement', 7, '001A00000000004AAA'),
      opp('006A00000000005AAA', 'Fjord Freight: pilot', 'Closed Won', 6000, '2026-10-15', null, 60, '001A00000000004AAA'),
      opp('006A00000000006AAA', 'Globex: renewal', 'Qualification', 15000, '2027-03-15', 'Book the renewal call', 20, '001A00000000005AAA'),
    ],
    stages: seedSalesforceStages(),
  }
}

// Truto integrated accounts. `crm` is 'hubspot', 'salesforce', 'both' or 'none'.
export function seedAccounts({ now = Date.now(), crm = 'hubspot' } = {}) {
  const account = (integration, label, data, extra = {}) => ({
    id: ACCOUNT_IDS[integration],
    tenant_id: TENANT_ID,
    environment_id: 'env-0001',
    integration: { name: integration, label },
    status: 'active',
    created_at: '2026-11-01T00:00:00.000Z',
    data,
    ...extra,
  })
  const out = [account('googlecalendar', 'Google Calendar', { user: { email: SELF }, events: seedEvents(now) })]
  if (crm === 'hubspot' || crm === 'both') {
    out.push(account('hubspot', 'HubSpot', seedHubspot(now), { scopes: ['crm.objects.contacts.read', 'crm.objects.contacts.write', 'crm.objects.deals.read', 'crm.objects.deals.write', 'crm.objects.companies.read'] }))
  }
  if (crm === 'salesforce' || crm === 'both') out.push(account('salesforce', 'Salesforce', seedSalesforce(now)))
  return out
}

// One app's sample account, for `restore`.
export function seedAccount(integration, now) {
  return seedAccounts({ now, crm: 'both' }).find((a) => a.integration.name === integration) || null
}
