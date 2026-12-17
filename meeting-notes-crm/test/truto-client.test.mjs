// The Truto client: paging, waits on a 429, retries on an outage, and
// errors that keep Truto's own message.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { TrutoApiError, createTrutoClient, isPlanLimit, neverSent, retryAfterMs } from '../server/truto.mjs'

// A fetch that answers from a list, and remembers each call.
function scripted(answers) {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url: new URL(url), init })
    const next = answers.shift()
    if (next instanceof Error) throw next
    const { status = 200, body = {}, headers = {} } = next
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers })
  }
  return { calls, fetchImpl }
}
function client(answers) {
  const s = scripted(answers)
  const waits = []
  const truto = createTrutoClient({ token: 'tok', apiUrl: 'http://127.0.0.1:1', fetchImpl: s.fetchImpl, sleep: async (ms) => waits.push(ms), log: () => {} })
  return { truto, waits, calls: s.calls }
}

describe('requests', () => {
  test('the token goes in the Authorization header, the query in the URL', async () => {
    const { truto, calls } = client([{ body: { ok: true } }])
    assert.deepEqual(await truto.get('/proxy/deals', { integrated_account_id: 'ia-1', skip: null }), { ok: true })
    assert.equal(calls[0].init.headers.Authorization, 'Bearer tok')
    assert.equal(calls[0].url.search, '?integrated_account_id=ia-1')
  })
  test('paging follows next_cursor until null, and stops at max', async () => {
    const pages = [
      { body: { result: [1, 2], next_cursor: 'a' } },
      { body: { result: [3, 4], next_cursor: 'b' } },
      { body: { result: [5], next_cursor: null } },
    ]
    const all = client([...pages])
    assert.deepEqual(await all.truto.listAll('/proxy/deals', { limit: 2 }), [1, 2, 3, 4, 5])
    assert.equal(all.calls[1].url.searchParams.get('next_cursor'), 'a')
    const some = client([...pages])
    assert.deepEqual(await some.truto.listPages('/proxy/deals', {}, { max: 3 }), { items: [1, 2, 3], more: true })
  })
})

describe('429', () => {
  test('a rate limit: wait Retry-After, then try again with a new idempotency key', async () => {
    const { truto, waits, calls } = client([{ status: 429, headers: { 'Retry-After': '2' }, body: {} }, { body: { id: 'x' } }])
    assert.deepEqual(await truto.patch('/proxy/deals/1', { a: 1 }, { idempotencyKey: 'k' }), { id: 'x' })
    assert.deepEqual(waits, [2000])
    assert.deepEqual(calls.map((c) => c.init.headers['Idempotency-Key']), ['k', 'k-retry1'])
  })
  test('truto_rate_limit_hold is a wait too, not a plan limit', async () => {
    const hold = { status: 429, headers: { 'Retry-After': '1' }, body: { truto_error_code: 'truto_rate_limit_hold' } }
    const { truto, waits } = client([hold, { body: { ok: 1 } }])
    assert.deepEqual(await truto.get('/proxy/events'), { ok: 1 })
    assert.deepEqual(waits, [1000])
    assert.equal(isPlanLimit(hold.body), false)
  })
  test('a plan limit is never tried again', async () => {
    const { truto, calls } = client([{ status: 429, body: { truto_error_code: 'api_calls_limit_reached', message: 'Limit reached' } }])
    const error = await truto.get('/proxy/events').catch((e) => e)
    assert.ok(error instanceof TrutoApiError)
    assert.equal(error.status, 429)
    assert.equal(error.code, 'api_calls_limit_reached')
    assert.equal(calls.length, 1)
  })
  test('three 429s: the error', async () => {
    const r = { status: 429, body: { message: 'slow down', truto_is_remote_error: true } }
    const { truto, calls } = client([r, r, r])
    const error = await truto.get('/proxy/events').catch((e) => e)
    assert.equal(error.remote, true)
    assert.equal(error.message, 'Truto answered 429 to GET /proxy/events: slow down')
    assert.equal(calls.length, 3)
  })
  test('a long hold (Retry-After: 900) fails at once, with no wait', async () => {
    const hold = { status: 429, headers: { 'Retry-After': '900' }, body: { truto_error_code: 'truto_rate_limit_hold', message: 'held' } }
    const { truto, waits, calls } = client([hold, { body: { ok: 1 } }])
    const error = await truto.get('/proxy/events').catch((e) => e)
    assert.ok(error instanceof TrutoApiError)
    assert.equal(error.status, 429)
    assert.equal(calls.length, 1)
    assert.deepEqual(waits, [])
  })
  test('Retry-After: seconds, an HTTP date, or 1 second', () => {
    const now = Date.parse('2026-12-16T09:00:00Z')
    assert.equal(retryAfterMs('3', now), 3000)
    assert.equal(retryAfterMs('Wed, 16 Dec 2026 09:00:05 GMT', now), 5000)
    assert.equal(retryAfterMs(null, now), 1000)
    assert.equal(retryAfterMs('3600', now), 3_600_000)
  })
})

describe('outages', () => {
  test('a GET is tried again after a 503', async () => {
    const { truto, waits } = client([{ status: 503, body: 'down' }, { body: { ok: 1 } }])
    assert.deepEqual(await truto.get('/integrated-account'), { ok: 1 })
    assert.deepEqual(waits, [250])
  })
  test('a write is not tried again after a 503: it may have reached the app', async () => {
    const { truto, calls } = client([{ status: 503, body: 'down' }, { body: {} }])
    const error = await truto.patch('/proxy/deals/1', {}, { idempotencyKey: 'k' }).catch((e) => e)
    assert.equal(error.status, 503)
    assert.equal(calls.length, 1)
  })
  test('a write is tried again once only when the request surely never left', async () => {
    const refused = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }) })
    const reset = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('reset'), { code: 'ECONNRESET' }) })
    assert.equal(neverSent(refused), true)
    assert.equal(neverSent(reset), false)
    const once = client([refused, { body: { ok: 1 } }])
    assert.deepEqual(await once.truto.post('/proxy/contacts', {}, { idempotencyKey: 'k' }), { ok: 1 })
    const never = client([reset, { body: {} }])
    const error = await never.truto.post('/proxy/contacts', {}, { idempotencyKey: 'k' }).catch((e) => e)
    assert.equal(error.network, true)
    assert.equal(never.calls.length, 1)
  })
  test('the account the call was for is on the error', async () => {
    const { truto } = client([{ status: 401, body: { message: 'Reconnect', truto_error_code: 'integrated_account_needs_reauth' } }])
    const error = await truto.get('/proxy/deals', { integrated_account_id: 'ia-9' }).catch((e) => e)
    assert.equal(error.accountId, 'ia-9')
    assert.equal(error.code, 'integrated_account_needs_reauth')
  })
})
