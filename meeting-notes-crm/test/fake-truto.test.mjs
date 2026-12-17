// The stand-in for Truto refuses what the real API refuses: one test per rule.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { ACCOUNT_IDS } from './seed.mjs'

const NOW = Date.parse('2026-12-16T09:00:00.000Z')
const CAL = ACCOUNT_IDS.googlecalendar
const HS = ACCOUNT_IDS.hubspot
const SF = ACCOUNT_IDS.salesforce

let fake
const call = async (method, path, { body, token = VALID_TOKEN, headers = {} } = {}) => {
  const response = await fetch(`${fake.url}${path}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await response.text()
  return { status: response.status, json: text ? JSON.parse(text) : null, headers: response.headers }
}

before(async () => {
  fake = await startFakeTruto({ now: () => NOW, crm: 'both' })
})
after(() => fake.close())

describe('Truto itself', () => {
  test('no token: 401 api_key_missing', async () => {
    const r = await call('GET', '/integrated-account', { token: null })
    assert.equal(r.status, 401)
    assert.equal(r.json.truto_error_code, 'api_key_missing')
  })
  test('a wrong token: 401', async () => {
    const r = await call('GET', '/integrated-account', { token: 'nope' })
    assert.equal(r.status, 401)
    assert.equal(r.json.truto_error_code, undefined)
  })
  test('the unified API without the Pro add-on: 402 unified_add_on_required', async () => {
    const r = await call('GET', `/unified/crm/opportunities?integrated_account_id=${HS}`)
    assert.equal(r.status, 402)
    assert.equal(r.json.truto_error_code, 'unified_add_on_required')
  })
  test('a proxy call without integrated_account_id: 400', async () => {
    assert.equal((await call('GET', '/proxy/deals')).status, 400)
  })
  test('an unknown account: 404', async () => {
    assert.equal((await call('GET', '/proxy/deals?integrated_account_id=nope')).status, 404)
  })
  test('a method the resource does not have: 400', async () => {
    const r = await call('DELETE', `/proxy/deals/301?integrated_account_id=${HS}`)
    assert.equal(r.status, 400)
    assert.match(r.json.message, /not defined/)
  })
  test('a link token needs tenant_id, or an account and no tenant_id', async () => {
    assert.equal((await call('POST', '/link-token', { body: {} })).status, 400)
    assert.equal((await call('POST', '/link-token', { body: { integrated_account_id: HS, tenant_id: 'x' } })).status, 400)
    assert.equal((await call('POST', '/link-token', { body: { integrated_account_id: 'nope' } })).status, 404)
    assert.equal((await call('POST', '/link-token', { body: { tenant_id: 'sales-rep' } })).status, 201)
  })
  test('an account that needs reconnecting: 401 integrated_account_needs_reauth', async () => {
    const f = await startFakeTruto({ now: () => NOW })
    f.state.accounts[0].status = 'needs_reauth'
    const r = await fetch(`${f.url}/proxy/events?integrated_account_id=${CAL}&calendar_id=primary`, { headers: { authorization: `Bearer ${VALID_TOKEN}` } })
    assert.equal(r.status, 401)
    assert.equal((await r.json()).truto_error_code, 'integrated_account_needs_reauth')
    await f.close()
  })
  test('the same Idempotency-Key answers the first answer again, errors too', async () => {
    const headers = { 'idempotency-key': 'k-1' }
    const first = await call('PATCH', `/proxy/deals/999?integrated_account_id=${HS}`, { body: { properties: { amount: '1' } }, headers })
    assert.equal(first.status, 404)
    fake.state.accounts.find((a) => a.id === HS).data.deals.push({ id: '999', properties: { pipeline: 'default' }, associations: {} })
    const again = await call('PATCH', `/proxy/deals/999?integrated_account_id=${HS}`, { body: { properties: { amount: '1' } }, headers })
    assert.equal(again.status, 404)
  })
  test('a rate-limit hold and a plan limit come through faults', async () => {
    const f = await startFakeTruto({
      now: () => NOW,
      faults: [
        { path: '/integrated-account', status: 429, headers: { 'Retry-After': '2' }, body: { statusCode: 429, message: 'held', truto_error_code: 'truto_rate_limit_hold' } },
      ],
    })
    const r = await fetch(`${f.url}/integrated-account`, { headers: { authorization: `Bearer ${VALID_TOKEN}` } })
    assert.equal(r.status, 429)
    assert.equal(r.headers.get('retry-after'), '2')
    await f.close()
  })
})

describe('Google Calendar', () => {
  test('events need calendar_id', async () => {
    assert.equal((await call('GET', `/proxy/events?integrated_account_id=${CAL}`)).status, 400)
  })
  test('orderBy=startTime needs singleEvents=true', async () => {
    const r = await call('GET', `/proxy/events?integrated_account_id=${CAL}&calendar_id=primary&orderBy=startTime`)
    assert.equal(r.status, 400)
    assert.equal(r.json.truto_is_remote_error, true)
  })
  test('lists the events between timeMin and timeMax, oldest first', async () => {
    const min = new Date(NOW - 7 * 86_400_000).toISOString()
    const r = await call('GET', `/proxy/events?integrated_account_id=${CAL}&calendar_id=primary&timeMin=${min}&timeMax=${new Date(NOW).toISOString()}&singleEvents=true&orderBy=startTime`)
    assert.equal(r.status, 200)
    const starts = r.json.result.map((e) => e.start.dateTime)
    assert.deepEqual(starts, [...starts].sort())
    assert.ok(!r.json.result.some((e) => e.id === 'ev-fjord-pilot-review' || e.id === 'ev-acme-kickoff'))
  })
  test('a missing scope: 403 scopes_missing', async () => {
    const f = await startFakeTruto({ now: () => NOW })
    f.state.accounts[0].missingScopes = ['https://www.googleapis.com/auth/calendar.readonly']
    const r = await fetch(`${f.url}/proxy/events?integrated_account_id=${CAL}&calendar_id=primary`, { headers: { authorization: `Bearer ${VALID_TOKEN}` } })
    assert.equal(r.status, 403)
    assert.equal((await r.json()).truto_error_insight.forbidden_error.value.refusal_basis, 'scopes_missing')
    await f.close()
  })
  test('the free calls on the Google app run out: 429 truto_app_call_limit', async () => {
    const f = await startFakeTruto({ now: () => NOW, googleCallLimit: 0 })
    const r = await fetch(`${f.url}/proxy/events?integrated_account_id=${CAL}&calendar_id=primary`, { headers: { authorization: `Bearer ${VALID_TOKEN}` } })
    assert.equal(r.status, 429)
    assert.equal((await r.json()).truto_error_code, 'truto_app_call_limit')
    await f.close()
  })
})

describe('HubSpot', () => {
  test('a page of more than 100: 400', async () => {
    assert.equal((await call('GET', `/proxy/deals?integrated_account_id=${HS}&limit=101`)).status, 400)
  })
  test('pipelines need object_type', async () => {
    assert.equal((await call('GET', `/proxy/pipelines?integrated_account_id=${HS}`)).status, 400)
  })
  test('an unknown deal: 404 OBJECT_NOT_FOUND', async () => {
    const r = await call('GET', `/proxy/deals/12345?integrated_account_id=${HS}`)
    assert.equal(r.status, 404)
    assert.equal(r.json.category, 'OBJECT_NOT_FOUND')
  })
  test('a stage of another pipeline: 400', async () => {
    const r = await call('PATCH', `/proxy/deals/301?integrated_account_id=${HS}`, { body: { properties: { dealstage: 'Closed Won' } } })
    assert.equal(r.status, 400)
  })
  test('an amount that is not a number, or a date that is not a date: 400', async () => {
    assert.equal((await call('PATCH', `/proxy/deals/301?integrated_account_id=${HS}`, { body: { properties: { amount: 'lots' } } })).status, 400)
    assert.equal((await call('PATCH', `/proxy/deals/301?integrated_account_id=${HS}`, { body: { properties: { closedate: 'soon' } } })).status, 400)
  })
  test('a contact whose email is there already: 409 CONFLICT', async () => {
    const r = await call('POST', `/proxy/contacts?integrated_account_id=${HS}`, { body: { properties: { email: 'Dana.Reyes@acmelogistics.com' } } })
    assert.equal(r.status, 409)
    assert.equal(r.json.category, 'CONFLICT')
  })
  test('a contact association that is not contact to deal, or to no deal: 400', async () => {
    const assoc = (typeId, id) => ({ properties: { email: `x${typeId}${id}@example.com` }, associations: [{ to: { id }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: typeId }] }] })
    assert.equal((await call('POST', `/proxy/contacts?integrated_account_id=${HS}`, { body: assoc(3, '301') })).status, 400)
    assert.equal((await call('POST', `/proxy/contacts?integrated_account_id=${HS}`, { body: assoc(4, '99999') })).status, 400)
    assert.equal((await call('POST', `/proxy/contacts?integrated_account_id=${HS}`, { body: assoc(4, '301') })).status, 201)
  })
  test('a write without the write scope: 403 MISSING_SCOPES', async () => {
    const f = await startFakeTruto({ now: () => NOW })
    f.state.accounts.find((a) => a.id === HS).scopes = []
    const r = await fetch(`${f.url}/proxy/deals/301?integrated_account_id=${HS}`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${VALID_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ properties: { amount: '1' } }),
    })
    assert.equal(r.status, 403)
    assert.equal((await r.json()).category, 'MISSING_SCOPES')
    await f.close()
  })
  test('amount comes back as a string and closedate as a datetime', async () => {
    const r = await call('GET', `/proxy/deals/302?integrated_account_id=${HS}&properties=amount,closedate`)
    assert.equal(typeof r.json.properties.amount, 'string')
    assert.match(r.json.properties.closedate, /T/)
  })
})

describe('Salesforce', () => {
  const q = (soql) => call('GET', `/proxy/query?integrated_account_id=${SF}&q=${encodeURIComponent(soql)}`)
  test('a query needs q: 400 MALFORMED_QUERY', async () => {
    const r = await call('GET', `/proxy/query?integrated_account_id=${SF}`)
    assert.equal(r.status, 400)
    assert.equal(r.json.errorCode, 'MALFORMED_QUERY')
  })
  test('an unknown object: 400 INVALID_TYPE; an unknown field: 400 INVALID_FIELD', async () => {
    assert.equal((await q('SELECT Id FROM Lead')).json.errorCode, 'INVALID_TYPE')
    assert.equal((await q('SELECT Nope FROM Opportunity')).json.errorCode, 'INVALID_FIELD')
  })
  test('a query answers the fields asked for, with Account lookups', async () => {
    const r = await q('SELECT Id, Name, Amount, Account.Name, Account.Website FROM Opportunity ORDER BY LastModifiedDate DESC')
    assert.equal(r.status, 200)
    assert.equal(r.json.result[0].Name, 'Acme Logistics: 50 seats')
    assert.equal(r.json.result[0].Account.Website, 'https://acmelogistics.com')
    assert.equal(r.json.result[0].StageName, undefined)
  })
  test('a stage that is not in the picklist: 400 INVALID_OR_NULL_FOR_RESTRICTED_PICKLIST', async () => {
    const r = await call('PATCH', `/proxy/opportunities/006A00000000001AAA?integrated_account_id=${SF}`, { body: { StageName: 'decisionmakerboughtin' } })
    assert.equal(r.status, 400)
    assert.equal(r.json.errorCode, 'INVALID_OR_NULL_FOR_RESTRICTED_PICKLIST')
  })
  test('a close date that is not YYYY-MM-DD, or an amount that is text: 400 JSON_PARSER_ERROR', async () => {
    assert.equal((await call('PATCH', `/proxy/opportunities/006A00000000001AAA?integrated_account_id=${SF}`, { body: { CloseDate: '2027-01-15T00:00:00Z' } })).json.errorCode, 'JSON_PARSER_ERROR')
    assert.equal((await call('PATCH', `/proxy/opportunities/006A00000000001AAA?integrated_account_id=${SF}`, { body: { Amount: '30000' } })).json.errorCode, 'JSON_PARSER_ERROR')
  })
  test('a next step over 255 characters: 400 STRING_TOO_LONG', async () => {
    const r = await call('PATCH', `/proxy/opportunities/006A00000000001AAA?integrated_account_id=${SF}`, { body: { NextStep: 'x'.repeat(256) } })
    assert.equal(r.json.errorCode, 'STRING_TOO_LONG')
  })
  test('an unknown opportunity: 404 NOT_FOUND', async () => {
    const r = await call('PATCH', `/proxy/opportunities/006A0000000000XAAA?integrated_account_id=${SF}`, { body: { Amount: 1 } })
    assert.equal(r.status, 404)
    assert.equal(r.json.errorCode, 'NOT_FOUND')
  })
  test('an update answers 204 with no body', async () => {
    const r = await call('PATCH', `/proxy/opportunities/006A00000000006AAA?integrated_account_id=${SF}`, { body: { Amount: 16000, CloseDate: '2027-03-20' } })
    assert.equal(r.status, 204)
    assert.equal(r.json, null)
  })
  test('a contact without LastName: 400 REQUIRED_FIELD_MISSING', async () => {
    const r = await call('POST', `/proxy/contacts?integrated_account_id=${SF}`, { body: { Email: 'a@b.com', FirstName: 'A' } })
    assert.equal(r.status, 400)
    assert.equal(r.json.errorCode, 'REQUIRED_FIELD_MISSING')
  })
  test('a contact on an unknown account: 400 INVALID_CROSS_REFERENCE_KEY', async () => {
    const r = await call('POST', `/proxy/contacts?integrated_account_id=${SF}`, { body: { Email: 'a@b.com', LastName: 'B', AccountId: '001A0000000000XAAA' } })
    assert.equal(r.json.errorCode, 'INVALID_CROSS_REFERENCE_KEY')
  })
})
