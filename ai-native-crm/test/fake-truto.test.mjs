// The stand-in refuses what Truto and the apps behind it refuse: one test per
// refusal, so a test against the stand-in can't pass where the real API fails.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { seedAccounts, TENANT_ID } from './seed.mjs'
import { NOW } from './helpers.mjs'

let fake
const call = async (method, path, { body, token = VALID_TOKEN, headers = {} } = {}) => {
  const response = await fetch(fake.url + path, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: response.status, body: await response.json().catch(() => null), headers: response.headers }
}
const hub = (path) => `/proxy/${path}${path.includes('?') ? '&' : '?'}integrated_account_id=acct-hubspot`

describe('the stand-in for Truto', () => {
  before(async () => {
    const accounts = seedAccounts({ now: NOW })
    // A paused account, and a Google account with an unticked scope.
    accounts.push({ ...accounts[1], id: 'acct-paused', status: 'needs_reauth' })
    accounts.push({ ...accounts[2], id: 'acct-noscope', missingScopes: ['https://www.googleapis.com/auth/calendar.readonly'] })
    // HubSpot connected without the write scopes.
    accounts.push({ ...accounts[0], id: 'acct-readonly', scopes: ['crm.objects.contacts.read'] })
    fake = await startFakeTruto({ accounts, now: () => NOW })
  })
  after(() => fake.close())

  test('401 without the Bearer token, and with a wrong one', async () => {
    assert.equal((await call('GET', '/integrated-account', { token: null })).status, 401)
    assert.equal((await call('GET', '/integrated-account', { token: 'wrong' })).status, 401)
  })

  test('link token: 400 without tenant_id', async () => {
    const r = await call('POST', '/link-token', { body: {} })
    assert.equal(r.status, 400)
    assert.match(r.body.message, /tenant_id is required/)
  })

  test('link token: 400 for tenant_id with integrated_account_id, 404 for an unknown account', async () => {
    assert.equal((await call('POST', '/link-token', { body: { integrated_account_id: 'acct-gmail', tenant_id: TENANT_ID } })).status, 400)
    assert.equal((await call('POST', '/link-token', { body: { integrated_account_id: 'acct-nope' } })).status, 404)
    assert.equal((await call('POST', '/link-token', { body: { tenant_id: TENANT_ID } })).status, 201)
  })

  test('the account list leaves out the data and scopes', async () => {
    const r = await call('GET', `/integrated-account?tenant_id=${TENANT_ID}`)
    assert.equal(r.status, 200)
    assert.ok(r.body.result.every((a) => !('data' in a) && !('scopes' in a)))
  })

  test('DELETE an unknown account: 404', async () => {
    assert.equal((await call('DELETE', '/integrated-account/acct-nope')).status, 404)
  })

  test('a Proxy call without integrated_account_id: 400', async () => {
    const r = await call('GET', '/proxy/contacts')
    assert.equal(r.status, 400)
    assert.match(r.body.message, /integrated_account_id is required/)
  })

  test('a Proxy call for an unknown account: 404', async () => {
    assert.equal((await call('GET', '/proxy/contacts?integrated_account_id=acct-nope')).status, 404)
  })

  test('a paused account: 401 integrated_account_needs_reauth', async () => {
    const r = await call('GET', '/proxy/messages?integrated_account_id=acct-paused')
    assert.equal(r.status, 401)
    assert.equal(r.body.truto_error_code, 'integrated_account_needs_reauth')
  })

  test('a method the resource lacks: 400 (Gmail can\'t send, HubSpot companies can\'t be created)', async () => {
    assert.equal((await call('POST', '/proxy/messages?integrated_account_id=acct-gmail', { body: { raw: 'x' } })).status, 400)
    assert.equal((await call('POST', hub('companies'), { body: { properties: {} } })).status, 400)
    assert.equal((await call('GET', '/proxy/unknown?integrated_account_id=acct-gmail')).status, 400)
  })

  test('Google: a missing scope is a 403 with refusal_basis scopes_missing', async () => {
    const r = await call('GET', '/proxy/events?integrated_account_id=acct-noscope&calendar_id=primary')
    assert.equal(r.status, 403)
    assert.equal(r.body.truto_is_remote_error, true)
    assert.equal(r.body.truto_error_insight.forbidden_error.value.refusal_basis, 'scopes_missing')
  })

  test('Gmail: 404 for an unknown message, 400 for an unknown format', async () => {
    assert.equal((await call('GET', '/proxy/messages/nope?integrated_account_id=acct-gmail')).status, 404)
    const list = await call('GET', '/proxy/messages?integrated_account_id=acct-gmail')
    const id = list.body.result[0].id
    assert.equal((await call('GET', `/proxy/messages/${id}?integrated_account_id=acct-gmail&format=bogus`)).status, 400)
    const meta = await call('GET', `/proxy/messages/${id}?integrated_account_id=acct-gmail&format=metadata`)
    assert.equal(meta.status, 200)
    assert.deepEqual(Object.keys(meta.body.payload), ['headers'])
  })

  test('Gmail lists ids only, newest first, and q leaves out the categories it names', async () => {
    const all = await call('GET', '/proxy/messages?integrated_account_id=acct-gmail&limit=100')
    assert.deepEqual(Object.keys(all.body.result[0]).sort(), ['id', 'threadId'])
    const filtered = await call('GET', `/proxy/messages?integrated_account_id=acct-gmail&q=${encodeURIComponent('-category:promotions -category:updates')}`)
    const count = (r) => r.body.result.length + (r.body.next_cursor ? 1000 : 0)
    assert.ok(count(filtered) < count(all))
  })

  test('Calendar: events without calendar_id is a 400', async () => {
    const r = await call('GET', '/proxy/events?integrated_account_id=acct-calendar')
    assert.equal(r.status, 400)
    assert.match(r.body.message, /calendar_id is required/)
  })

  test('HubSpot: a list page over 100 is refused', async () => {
    const r = await call('GET', hub('contacts?limit=101'))
    assert.equal(r.status, 400)
    assert.equal(r.body.category, 'VALIDATION_ERROR')
  })

  test('HubSpot: pipelines need object_type, and the list leaves out the stages', async () => {
    assert.equal((await call('GET', hub('pipelines'))).status, 400)
    const list = await call('GET', hub('pipelines?object_type=deals'))
    assert.ok(list.body.result.every((p) => !('stages' in p)))
    const one = await call('GET', hub('pipelines/default?object_type=deals'))
    assert.equal(one.body.stages.length, 7)
  })

  test('HubSpot: a contact with an email already there is a 409 CONFLICT naming the existing id', async () => {
    const r = await call('POST', hub('contacts'), { body: { properties: { email: 'ANA.RUIZ@acmerobotics.com' } } })
    assert.equal(r.status, 409)
    assert.equal(r.body.category, 'CONFLICT')
    assert.match(r.body.message, /Existing ID: 201/)
  })

  test('HubSpot: a contact without an email is refused', async () => {
    assert.equal((await call('POST', hub('contacts'), { body: { properties: { firstname: 'X' } } })).status, 400)
  })

  test('HubSpot: a write without its scope is a 403 MISSING_SCOPES', async () => {
    const r = await call('POST', '/proxy/contacts?integrated_account_id=acct-readonly', { body: { properties: { email: 'new@x.com' } } })
    assert.equal(r.status, 403)
    assert.equal(r.body.category, 'MISSING_SCOPES')
    assert.equal((await call('PATCH', '/proxy/deals/5001?integrated_account_id=acct-readonly', { body: { properties: { dealstage: 'closedwon' } } })).status, 403)
  })

  test('HubSpot: a note needs hs_timestamp', async () => {
    const r = await call('POST', hub('notes'), { body: { properties: { hs_note_body: 'x' } } })
    assert.equal(r.status, 400)
    assert.match(r.body.message, /hs_timestamp/)
  })

  test('HubSpot: a note needs association type 202 (contact) or 214 (deal), to a record that exists', async () => {
    const note = (type, id) => ({
      properties: { hs_note_body: 'x', hs_timestamp: new Date(NOW).toISOString() },
      associations: [{ to: { id }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: type }] }],
    })
    assert.equal((await call('POST', hub('notes'), { body: note(1, '201') })).status, 400)
    assert.equal((await call('POST', hub('notes'), { body: note(202, '99999') })).status, 400)
    assert.equal((await call('POST', hub('notes'), { body: note(202, '201') })).status, 201)
    assert.equal((await call('POST', hub('notes'), { body: note(214, '5001') })).status, 201)
  })

  test('HubSpot: a stage from another pipeline is a 400 VALIDATION_ERROR', async () => {
    const r = await call('PATCH', hub('deals/5001'), { body: { properties: { dealstage: '7744122' } } })
    assert.equal(r.status, 400)
    assert.equal(r.body.category, 'VALIDATION_ERROR')
    assert.equal((await call('PATCH', hub('deals/9999'), { body: { properties: { dealstage: 'closedwon' } } })).status, 404)
  })

  test('Idempotency-Key: the same key returns the first answer, an error included', async () => {
    const headers = { 'Idempotency-Key': 'k-1' }
    const body = { properties: { email: 'idem@newco.com' } }
    const first = await call('POST', hub('contacts'), { body, headers })
    const second = await call('POST', hub('contacts'), { body, headers })
    assert.equal(first.status, 201)
    assert.deepEqual(second, { ...second, status: 201, body: first.body })
    const other = await call('POST', hub('contacts'), { body, headers: { 'Idempotency-Key': 'k-2' } })
    assert.equal(other.status, 409)
    const again = await call('POST', hub('contacts'), { body, headers: { 'Idempotency-Key': 'k-2' } })
    assert.equal(again.status, 409)
  })
})

describe('the stand-in\'s limits', () => {
  test('Google: 429 truto_app_call_limit after the free weighted calls', async () => {
    const limited = await startFakeTruto({ now: () => NOW, googleCallLimit: 2 })
    try {
      const get = () => fetch(`${limited.url}/proxy/oauth_user_info?integrated_account_id=acct-gmail`, { headers: { Authorization: `Bearer ${VALID_TOKEN}` } })
      assert.equal((await get()).status, 200)
      assert.equal((await get()).status, 200)
      const third = await get()
      assert.equal(third.status, 429)
      assert.equal((await third.json()).truto_error_code, 'truto_app_call_limit')
      // HubSpot is not Google: it is not counted.
      const hubspot = await fetch(`${limited.url}/proxy/companies?integrated_account_id=acct-hubspot`, { headers: { Authorization: `Bearer ${VALID_TOKEN}` } })
      assert.equal(hubspot.status, 200)
    } finally {
      await limited.close()
    }
  })

  test('an app\'s rate limit: 429 with Retry-After, once', async () => {
    const limited = await startFakeTruto({ now: () => NOW, rateLimitOnce: ['/proxy/contacts'] })
    try {
      const get = () => fetch(`${limited.url}/proxy/contacts?integrated_account_id=acct-hubspot`, { headers: { Authorization: `Bearer ${VALID_TOKEN}` } })
      const first = await get()
      assert.equal(first.status, 429)
      assert.equal(first.headers.get('retry-after'), '1')
      assert.equal((await get()).status, 200)
    } finally {
      await limited.close()
    }
  })
})
