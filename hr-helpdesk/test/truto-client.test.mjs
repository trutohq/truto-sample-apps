// The Truto client: Bearer token, paging, retries, and plain errors.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { plainError } from '../server/plainError.mjs'
import { createTrutoClient, retryAfterMs, TrutoApiError } from '../server/truto.mjs'

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

// A fetch that answers from a list, one answer per call, and keeps what was sent.
function scripted(answers) {
  const sent = []
  const fetchImpl = async (url, init) => {
    sent.push({ url: String(url), init })
    const next = answers.shift()
    if (next instanceof Error) throw next
    return typeof next === 'function' ? next(url, init) : next
  }
  return { sent, fetchImpl }
}
const client = (fetchImpl, extra = {}) => {
  const waits = []
  return { waits, truto: createTrutoClient({ token: 'secret-token', apiUrl: 'https://api.test', fetchImpl, sleep: async (ms) => waits.push(ms), log: () => {}, ...extra }) }
}

describe('the Truto client', () => {
  test('sends the Bearer token, and never gives it to onCall', async () => {
    const seen = []
    const { sent, fetchImpl } = scripted([json(200, { ok: true })])
    const { truto } = client(fetchImpl, { onCall: (c) => seen.push(c) })
    await truto.get('/proxy/contacts', { integrated_account_id: 'a1' })
    assert.equal(sent[0].init.headers.Authorization, 'Bearer secret-token')
    assert.equal(sent[0].url, 'https://api.test/proxy/contacts?integrated_account_id=a1')
    assert.equal(JSON.stringify(seen).includes('secret-token'), false)
    assert.equal(seen[0].status, 200)
  })

  test('follows next_cursor until it is null', async () => {
    const { sent, fetchImpl } = scripted([json(200, { result: [1, 2], next_cursor: 'c2' }), json(200, { result: [3], next_cursor: null })])
    const { truto } = client(fetchImpl)
    assert.deepEqual(await truto.listPages('/proxy/x', { a: 1 }), { items: [1, 2, 3], more: false })
    assert.match(sent[1].url, /next_cursor=c2/)
    assert.match(sent[1].url, /a=1/)
  })

  test('stops at max and says there is more', async () => {
    const { sent, fetchImpl } = scripted([json(200, { result: [1, 2], next_cursor: 'c2' }), json(200, { result: [3, 4], next_cursor: 'c3' })])
    const { truto } = client(fetchImpl)
    assert.deepEqual(await truto.listPages('/proxy/x', {}, { max: 3 }), { items: [1, 2, 3], more: true })
    assert.equal(sent.length, 2)
  })

  test('a 429 rate limit waits Retry-After and tries again, with a new idempotency key', async () => {
    const { sent, fetchImpl } = scripted([json(429, { message: 'slow down' }, { 'Retry-After': '3' }), json(201, { id: '1' })])
    const { truto, waits } = client(fetchImpl)
    assert.deepEqual(await truto.post('/proxy/notes', { x: 1 }, { idempotencyKey: 'k' }), { id: '1' })
    assert.deepEqual(waits, [3000])
    assert.equal(sent[0].init.headers['Idempotency-Key'], 'k')
    assert.equal(sent[1].init.headers['Idempotency-Key'], 'k-retry1')
  })

  test('a plan limit (429 with a truto_error_code, or 402) is never tried again', async () => {
    for (const answer of [json(429, { truto_error_code: 'free_plan_call_limit', message: 'limit' }), json(402, { truto_error_code: 'truto_app_balance_empty' })]) {
      const { sent, fetchImpl } = scripted([answer])
      const { truto } = client(fetchImpl)
      const error = await truto.get('/proxy/x').catch((e) => e)
      assert.ok(error instanceof TrutoApiError)
      assert.equal(sent.length, 1)
      assert.equal(plainError(error).code, 'plan_limit')
    }
  })

  test('a 503 is tried again for a read, never for a write', async () => {
    const read = scripted([json(503, {}), json(200, { ok: 1 })])
    assert.deepEqual(await client(read.fetchImpl).truto.get('/proxy/x'), { ok: 1 })
    const write = scripted([json(503, {}), json(200, { ok: 1 })])
    const error = await client(write.fetchImpl).truto.delete('/integrated-account/a1').catch((e) => e)
    assert.equal(error.status, 503)
    assert.equal(write.sent.length, 1)
  })

  test('a write is sent again after a network error only when it surely never left', async () => {
    const refused = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })
    const reset = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } })
    const a = scripted([refused, json(201, { id: 1 })])
    assert.deepEqual(await client(a.fetchImpl).truto.post('/proxy/notes', {}, { idempotencyKey: 'k' }), { id: 1 })
    const b = scripted([reset, json(201, { id: 1 })])
    const error = await client(b.fetchImpl).truto.post('/proxy/notes', {}, { idempotencyKey: 'k' }).catch((e) => e)
    assert.equal(error.network, true)
    assert.equal(b.sent.length, 1)
  })

  test('a call with no answer stops after the time limit', async () => {
    const fetchImpl = (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)))
    const { truto } = client(fetchImpl, { timeoutMs: 30 })
    const error = await truto.post('/proxy/notes', {}).catch((e) => e)
    assert.equal(error.timedOut, true)
    assert.equal(plainError(error, 'BambooHR').code, 'slow')
  })

  test('Retry-After: seconds, a date, or 1 second when missing, at most a minute', () => {
    assert.equal(retryAfterMs('2'), 2000)
    assert.equal(retryAfterMs(null), 1000)
    assert.equal(retryAfterMs('9999'), 60_000)
    assert.equal(retryAfterMs(new Date(10_000).toUTCString(), 5_000), 5000)
  })
})

describe('plain errors', () => {
  const error = (status, body) => new TrutoApiError(status, 'GET', '/proxy/x', body)
  const cases = [
    ['a paused account', error(401, { truto_error_code: 'integrated_account_needs_reauth' }), 'app_signed_out'],
    ['the app signed out', error(401, { truto_is_remote_error: true }), 'app_signed_out'],
    ['Truto refused the token', error(401, { message: 'Unauthorized' }), 'truto_token'],
    ['a Google scope missing', error(403, { truto_is_remote_error: true, truto_error_insight: { forbidden_error: { value: { refusal_basis: 'scopes_missing' } } } }), 'missing_scope'],
    ['an account Truto no longer has', error(404, { message: 'Integrated account not found' }), 'not_connected'],
    ['the Google connections used', error(400, { truto_error_code: 'truto_app_connection_limit', message: 'limit' }), 'connection_limit'],
    ['no OAuth app set up in Truto', error(400, { truto_error_code: 'app_credentials_not_configured', message: 'no credentials' }), 'app_not_configured'],
    ['402', error(402, { truto_error_code: 'truto_app_balance_empty' }), 'plan_limit'],
    ['the Google free calls used', error(429, { truto_error_code: 'truto_app_call_limit' }), 'plan_limit'],
    ['the app is busy', error(429, { truto_is_remote_error: true }), 'app_busy'],
    ['Truto is busy', error(429, {}), 'truto_busy'],
    ['the app is down', error(500, { truto_is_remote_error: true }), 'app_down'],
    ['Truto is down', error(500, {}), 'truto_down'],
    ['Truto unreachable', new TrutoApiError(null, 'GET', '/x', null, { cause: new Error('x') }), 'truto_down'],
    ['another refusal', error(400, { message: 'bad' }), 'truto_error'],
  ]
  for (const [name, e, code] of cases) {
    test(`${name}: ${code}, with Truto's words only in the details`, () => {
      const plain = plainError(e, 'Google Drive')
      assert.equal(plain.code, code)
      assert.equal(plain.details, e.message)
      assert.equal(plain.error.includes('Truto answered'), false)
    })
  }

  test('the sentences the plan promised', () => {
    assert.equal(plainError(error(401, {})).error, 'The Truto API token is wrong. Check TRUTO_API_TOKEN on the server.')
    assert.equal(plainError(error(401, { truto_error_code: 'integrated_account_needs_reauth' }), 'BambooHR').error, 'BambooHR needs reconnecting. Open Connections and press Reconnect.')
    assert.equal(plainError(error(402, {})).error, 'Your Truto plan doesn\'t include this call.')
    assert.equal(plainError(error(429, { truto_is_remote_error: true }), 'BambooHR').error, 'BambooHR is busy. Try again in a minute.')
    assert.equal(plainError(error(429, { truto_error_code: 'truto_app_call_limit' }), 'Google Drive').error, 'You\'ve used this month\'s Truto calls for Google Drive.')
    assert.equal(
      plainError(error(400, { truto_error_code: 'app_credentials_not_configured' }), 'Google Drive').error,
      'Truto has no sign-in set up for Google Drive. Add the app\'s credentials in the Truto dashboard, then try again.',
    )
    assert.equal(
      plainError(error(400, { truto_error_code: 'truto_app_connection_limit' }), 'Google Drive').error,
      'Your Truto plan allows no more Google connections. Disconnect one in the Truto dashboard, or change your plan.',
    )
    assert.equal(plainError(error(503, {})).error, 'Truto isn\'t answering right now. Try again in a few minutes.')
  })
})
