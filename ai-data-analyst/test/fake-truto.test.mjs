// The Truto stand-in refuses what Truto (and each app behind it) refuses:
// one test for each refusal.
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { analystSeed, HUBSPOT_ACCOUNT_ID, STRIPE_ACCOUNT_ID, TENANT_ID, ZENDESK_ACCOUNT_ID } from './seed.mjs'

const today = '2026-12-17'
let fake
before(async () => {
  fake = await startFakeTruto({ accounts: analystSeed({ today }), today })
})
after(() => fake.close())

async function call(path, { method = 'GET', token = VALID_TOKEN, body } = {}) {
  const res = await fetch(`${fake.url}${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: res.status, body: await res.json() }
}

describe('Truto stand-in refusals', () => {
  test('no token or a wrong token: 401', async () => {
    assert.equal((await call('/integrated-account', { token: null })).status, 401)
    assert.equal((await call('/integrated-account', { token: 'wrong' })).status, 401)
  })
  test('a proxy call without integrated_account_id: 400', async () => {
    const r = await call('/proxy/deals')
    assert.equal(r.status, 400)
    assert.match(r.body.message, /integrated_account_id/)
  })
  test('an unknown account: 404', async () => {
    assert.equal((await call('/proxy/deals?integrated_account_id=nope')).status, 404)
  })
  test('a resource the app does not have: 400', async () => {
    const r = await call(`/proxy/invoices?integrated_account_id=${HUBSPOT_ACCOUNT_ID}`)
    assert.equal(r.status, 400)
    assert.match(r.body.message, /not defined/)
  })
  test('a write never reaches the app: 405', async () => {
    const r = await call(`/proxy/deals?integrated_account_id=${HUBSPOT_ACCOUNT_ID}`, { method: 'POST', body: { properties: {} } })
    assert.equal(r.status, 405)
  })
  test('HubSpot pipelines without object_type: 400', async () => {
    assert.equal((await call(`/proxy/pipelines?integrated_account_id=${HUBSPOT_ACCOUNT_ID}`)).status, 400)
  })
  test('HubSpot limit over 100: the app refuses with 400', async () => {
    const r = await call(`/proxy/deals?integrated_account_id=${HUBSPOT_ACCOUNT_ID}&limit=101`)
    assert.equal(r.status, 400)
    assert.equal(r.body.truto_is_remote_error, true)
  })
  test('Stripe limit outside 1 to 100: the app refuses with 400', async () => {
    assert.equal((await call(`/proxy/charges?integrated_account_id=${STRIPE_ACCOUNT_ID}&limit=101`)).status, 400)
    assert.equal((await call(`/proxy/charges?integrated_account_id=${STRIPE_ACCOUNT_ID}&limit=0`)).status, 400)
  })
  test('link token: neither tenant_id nor an account is 400; both is 400; an unknown account is 404', async () => {
    assert.equal((await call('/link-token', { method: 'POST', body: {} })).status, 400)
    assert.equal((await call('/link-token', { method: 'POST', body: { tenant_id: TENANT_ID, integrated_account_id: HUBSPOT_ACCOUNT_ID } })).status, 400)
    assert.equal((await call('/link-token', { method: 'POST', body: { integrated_account_id: 'nope' } })).status, 404)
    assert.equal((await call('/link-token', { method: 'POST', body: { tenant_id: TENANT_ID } })).status, 201)
  })
})

describe('Truto stand-in shapes', () => {
  test('HubSpot returns only the default properties unless the call names them', async () => {
    const plain = await call(`/proxy/deals?integrated_account_id=${HUBSPOT_ACCOUNT_ID}&limit=5`)
    const deal = plain.body.result[0]
    assert.equal(deal.properties.hs_v2_date_entered_current_stage, undefined)
    assert.equal(deal.properties.hs_is_closed, undefined)
    assert.equal(deal.associations, undefined)
    const named = await call(`/proxy/deals?integrated_account_id=${HUBSPOT_ACCOUNT_ID}&limit=5&properties=dealname,hs_is_closed&associations=companies`)
    assert.ok('hs_is_closed' in named.body.result[0].properties)
    assert.equal(named.body.result[0].properties.amount, undefined)
    assert.ok(named.body.result.some((d) => d.associations?.companies?.results?.[0]?.id))
  })
  test('Stripe subscriptions leave out cancelled ones unless status=all', async () => {
    const plain = await call(`/proxy/subscriptions?integrated_account_id=${STRIPE_ACCOUNT_ID}&limit=100`)
    assert.ok(plain.body.result.every((s) => s.status !== 'canceled'))
    const all = await call(`/proxy/subscriptions?integrated_account_id=${STRIPE_ACCOUNT_ID}&limit=100&status=all`)
    assert.ok(all.body.result.some((s) => s.status === 'canceled'))
  })
  test('lists page with next_cursor until it is null', async () => {
    const first = await call(`/proxy/tickets?integrated_account_id=${ZENDESK_ACCOUNT_ID}&limit=100`)
    assert.equal(first.body.result.length, 100)
    assert.ok(first.body.next_cursor)
    const last = await call(`/proxy/tickets?integrated_account_id=${ZENDESK_ACCOUNT_ID}&limit=100&next_cursor=200`)
    assert.equal(last.body.next_cursor, null)
  })
})
