// Reading each app through Truto's Proxy API: the calls the readers make,
// the fields they ask for, paging, retries, and the rows they build.
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { analystSeed, HUBSPOT_ACCOUNT_ID, STRIPE_ACCOUNT_ID, ZENDESK_ACCOUNT_ID } from './seed.mjs'
import { createTrutoClient, TrutoApiError } from '../server/truto.mjs'
import { plainError } from '../server/plainError.mjs'
import { readHubSpot, dealRow } from '../server/sources/hubspot.mjs'
import { readStripe, invoiceRow, customerRow } from '../server/sources/stripe.mjs'
import { readZendesk, organizationRow } from '../server/sources/zendesk.mjs'
import { companyDomain } from '../server/sources/common.mjs'

const today = '2026-12-17'
const quiet = () => {}
const client = (fake, extra = {}) => createTrutoClient({ token: VALID_TOKEN, apiUrl: fake.url, log: quiet, sleep: async () => {}, ...extra })

describe('readers', () => {
  let fake
  before(async () => {
    fake = await startFakeTruto({ accounts: analystSeed({ today }), today })
  })
  after(() => fake.close())

  test('HubSpot: asks for every deal property it uses, the company association, and company name and domain', async () => {
    fake.state.calls.length = 0
    const { tables } = await readHubSpot(client(fake), HUBSPOT_ACCOUNT_ID, { today })
    const deals = fake.state.calls.find((c) => c.path === '/proxy/deals')
    const props = deals.query.properties.split(',')
    for (const p of ['dealname', 'amount', 'dealstage', 'pipeline', 'closedate', 'createdate', 'hs_is_closed', 'hs_is_closed_won', 'hs_v2_date_entered_current_stage']) assert.ok(props.includes(p), p)
    assert.equal(deals.query.associations, 'companies')
    assert.equal(fake.state.calls.find((c) => c.path === '/proxy/companies').query.properties, 'name,domain')
    assert.equal(fake.state.calls.find((c) => c.path === '/proxy/pipelines').query.object_type, 'deals')
    // With the fields asked for, every deal has its stage date, and most have a company.
    assert.equal(tables.deals.length, 40)
    const halvorsen = tables.deals.find((d) => d.name.startsWith('Halvorsen'))
    assert.equal(halvorsen.stage, 'Contract sent')
    assert.equal(halvorsen.days_in_stage, 74)
    assert.equal(halvorsen.company_domain, 'halvorsen.example')
    assert.equal(halvorsen.is_closed, false)
    assert.ok(tables.deals.filter((d) => d.company_name).length >= 38)
  })

  test('Stripe: lists subscriptions with status=all, so cancelled ones are counted', async () => {
    fake.state.calls.length = 0
    const { tables } = await readStripe(client(fake), STRIPE_ACCOUNT_ID, { today })
    assert.equal(fake.state.calls.find((c) => c.path === '/proxy/subscriptions').query.status, 'all')
    assert.ok(fake.state.calls.every((c) => c.query.limit === '100'))
    assert.ok(tables.subscriptions.some((s) => s.status === 'canceled'))
  })

  test('Zendesk: tickets get their organization and its company domain', async () => {
    const { tables } = await readZendesk(client(fake), ZENDESK_ACCOUNT_ID, { today })
    assert.equal(tables.tickets.length, 300)
    const northpeak = tables.tickets.filter((t) => t.organization_name === 'Northpeak Logistics')
    assert.equal(northpeak.length, 72)
    assert.ok(northpeak.every((t) => t.company_domain === 'northpeak.example'))
  })

  test('every call is a GET: the readers never write', () => {
    assert.ok(fake.state.calls.every((c) => c.method === 'GET'))
  })
})

describe('rows', () => {
  test('a personal email domain names no company, so it joins nothing', () => {
    assert.equal(companyDomain('jo.baker@gmail.com'), null)
    assert.equal(companyDomain('ari@Outlook.com'), null)
    assert.equal(companyDomain('billing@northpeak.example'), 'northpeak.example')
    assert.equal(customerRow({ id: 'cus_1', email: 'pat@gmail.com' }).company_domain, null)
    assert.equal(organizationRow({ id: 1, domain_names: ['gmail.com', 'outlook.com'] }).company_domain, null)
    assert.equal(organizationRow({ id: 2, domain_names: ['gmail.com', 'acme.example'] }).company_domain, 'acme.example')
  })
  test('days_late: paid after the due date, open and past due, not yet due', () => {
    const day = (d) => Date.parse(`${d}T12:00:00Z`) / 1000
    assert.equal(invoiceRow({ status: 'paid', due_date: day('2026-11-01'), status_transitions: { paid_at: day('2026-11-11') } }, undefined, today).days_late, 10)
    assert.equal(invoiceRow({ status: 'paid', due_date: day('2026-11-11'), status_transitions: { paid_at: day('2026-11-01') } }, undefined, today).days_late, -10)
    assert.equal(invoiceRow({ status: 'open', due_date: day('2026-12-07') }, undefined, today).days_late, 10)
    assert.equal(invoiceRow({ status: 'open', due_date: day('2026-12-30') }, undefined, today).days_late, null)
  })
  test('days_in_stage falls back to the last change when HubSpot has no stage date', () => {
    const row = dealRow({ id: '1', properties: { dealname: 'x', hs_lastmodifieddate: '2026-12-07T00:00:00Z' } }, { today })
    assert.equal(row.days_in_stage, 10)
  })
})

describe('Truto client', () => {
  test('follows next_cursor to the end', async () => {
    const fake = await startFakeTruto({ accounts: analystSeed({ today }), today, pageSize: 30 })
    try {
      const list = await client(fake).listAll('/proxy/tickets', { integrated_account_id: ZENDESK_ACCOUNT_ID, limit: 100 })
      assert.equal(list.length, 300)
      assert.equal(list.truncated, false)
      const cut = await client(fake).listAll('/proxy/tickets', { integrated_account_id: ZENDESK_ACCOUNT_ID, limit: 100 }, { max: 50 })
      assert.equal(cut.length, 50)
      assert.equal(cut.truncated, true)
    } finally {
      await fake.close()
    }
  })
  test('waits Retry-After on a 429, then tries again', async () => {
    const fake = await startFakeTruto({ accounts: analystSeed({ today }), today, rateLimitOnce: ['/proxy/tickets'] })
    const waits = []
    try {
      const list = await client(fake, { sleep: async (ms) => waits.push(ms) }).listAll('/proxy/tickets', { integrated_account_id: ZENDESK_ACCOUNT_ID, limit: 100 })
      assert.equal(list.length, 300)
      assert.ok(waits.includes(1000))
    } finally {
      await fake.close()
    }
  })
  test('never tries a plan limit again', async () => {
    const fake = await startFakeTruto({
      accounts: analystSeed({ today }),
      today,
      faults: [{ path: '/proxy/tickets', status: 429, times: 5, body: { statusCode: 429, message: 'Limit', truto_error_code: 'free_plan_call_limit' } }],
    })
    try {
      await client(fake).listAll('/proxy/tickets', { integrated_account_id: ZENDESK_ACCOUNT_ID }).catch(() => {})
      assert.equal(fake.state.calls.filter((c) => c.path === '/proxy/tickets').length, 1)
    } finally {
      await fake.close()
    }
  })
  for (const [name, fault, code] of [
    ['a wrong token', null, 'truto_token'],
    ['an app that signed the account out', { status: 401, remote: true }, 'app_signed_out'],
    ['a plan limit (402)', { status: 402 }, 'plan_limit'],
    ['a plan limit (429 with a code)', { status: 429, body: { statusCode: 429, message: 'Limit', truto_error_code: 'free_plan_call_limit' } }, 'plan_limit'],
    ['the app down', { status: 503, remote: true, times: 5 }, 'app_down'],
    ['Truto down', { status: 500 }, 'truto_down'],
  ]) {
    test(`plain words for ${name}`, async () => {
      const fake = await startFakeTruto({ accounts: analystSeed({ today }), today, faults: fault ? [{ path: '/proxy/tickets', ...fault }] : [] })
      try {
        const c = fault ? client(fake) : createTrutoClient({ token: 'wrong', apiUrl: fake.url, log: quiet, sleep: async () => {} })
        const error = await c.listAll('/proxy/tickets', { integrated_account_id: ZENDESK_ACCOUNT_ID }).catch((e) => e)
        assert.ok(error instanceof TrutoApiError)
        const plain = plainError(error, 'Zendesk')
        assert.equal(plain.code, code)
        assert.doesNotMatch(plain.error, /test-api-token|wrong/)
      } finally {
        await fake.close()
      }
    })
  }
})
