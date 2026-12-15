import { test } from 'node:test'
import assert from 'node:assert/strict'
import { plainError } from '../server/plainError.mjs'
import { TrutoApiError } from '../server/truto.mjs'

const failed = (status, body, path = '/proxy/contacts') => new TrutoApiError(status, 'GET', path, body, { accountId: 'acc' })

test('the app down (5xx passed on by Truto) names the app and says the data is safe', () => {
  for (const status of [500, 502, 503, 504]) {
    const plain = plainError(failed(status, { statusCode: status, message: 'Service Unavailable', truto_is_remote_error: true }), 'HubSpot')
    assert.equal(plain.error, "HubSpot isn't answering right now. That's on HubSpot's side, and your data is safe. Try again in a few minutes.")
    assert.equal(plain.code, 'app_down')
    assert.match(plain.details, new RegExp(`Truto answered ${status} to GET /proxy/contacts: Service Unavailable`))
  }
  assert.match(plainError(failed(503, { truto_is_remote_error: true }), 'QuickBooks Online').error, /^QuickBooks Online isn't answering right now\. That's on QuickBooks Online's side/)
  // With no app name, the sentence still reads right mid-way.
  assert.match(plainError(failed(503, { truto_is_remote_error: true })).error, /^The connected app isn't answering right now\. That's on the connected app's side,/)
})

test('an error on an account route knows its account from the path', () => {
  assert.equal(new TrutoApiError(500, 'POST', '/integrated-account/abc-1/mcp', {}).accountId, 'abc-1')
  assert.equal(new TrutoApiError(500, 'GET', '/integrated-account', {}).accountId, null)
})

test('Truto\'s own generic 500 (the 14 Dec error) says Truto is not answering', () => {
  // The exact answer Truto gives for an error it did not expect: no truto_is_remote_error.
  const body = { statusCode: 500, error: 'Internal Server Error', message: 'Internal server error', request_id: '00000000-0000-4000-8000-000000000000' }
  const plain = plainError(failed(500, body), 'HubSpot')
  assert.equal(plain.error, "Truto isn't answering right now. Your data is safe. Try again in a minute.")
  assert.equal(plain.code, 'truto_down')
  assert.equal(plain.details, 'Truto answered 500 to GET /proxy/contacts: Internal server error')
})

test('Truto not reached says Truto is not answering', () => {
  const error = new TrutoApiError(null, 'GET', '/x', null, { cause: new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }) })
  const plain = plainError(error)
  assert.equal(plain.code, 'truto_down')
  assert.equal(plain.details, 'Could not reach Truto for GET /x: ECONNREFUSED')
})

test('a wrong API token says where to fix it; the app\'s own 401 says to reconnect the app', () => {
  assert.equal(plainError(failed(401, { statusCode: 401, message: 'Unauthorized' })).code, 'truto_token')
  const app = plainError(failed(401, { statusCode: 401, message: 'expired', truto_is_remote_error: true }), 'HubSpot')
  assert.equal(app.error, 'HubSpot signed Chasewell out. Reconnect it on the Connections page, then try again.')
  assert.equal(app.code, 'app_signed_out')
})

test('a plan limit (402, or 429 with truto_error_code) says to check the plan', () => {
  for (const error of [failed(402, { statusCode: 402, truto_error_code: 'unified_add_on_required' }), failed(429, { statusCode: 429, truto_error_code: 'free_plan_call_limit' })]) {
    const plain = plainError(error, 'HubSpot')
    assert.equal(plain.error, "Your Truto plan's limit is reached. Check your plan and usage in the Truto dashboard, then try again.")
    assert.equal(plain.code, 'plan_limit')
  }
})

test('a rate limit says whose, and to wait', () => {
  assert.equal(plainError(failed(429, { truto_is_remote_error: true }), 'HubSpot').code, 'app_busy')
  assert.equal(plainError(failed(429, { message: 'slow' }), 'HubSpot').code, 'truto_busy')
})

test('any other refusal says who refused, and keeps the reason in the details', () => {
  const plain = plainError(failed(400, { message: 'Method list is not defined' }, '/proxy/invoices'))
  assert.equal(plain.error, 'Truto refused this request. Try again; if it keeps happening, the details say why.')
  assert.match(plain.details, /Method list is not defined/)
  assert.match(plainError(failed(403, { truto_is_remote_error: true }), 'HubSpot').error, /^HubSpot refused this request/)
  assert.equal(plainError(new Error('boom')).code, 'unexpected')
})
