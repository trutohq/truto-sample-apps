import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createTrutoClient, redact, retryAfterMs, TrutoApiError } from '../server/truto.mjs'
import { loadConfig } from '../server/config.mjs'

function fakeFetch(responses) {
  const calls = []
  const impl = async (url, init) => {
    calls.push({ url: String(url), init })
    const { status = 200, body, headers } = responses.shift()
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers })
  }
  return { impl, calls }
}
const client = (impl, sleep = async () => {}) => createTrutoClient({ token: 't', apiUrl: 'https://api.example', fetchImpl: impl, sleep })

test('sends the Bearer token and JSON body, and drops empty query values', async () => {
  const { impl, calls } = fakeFetch([{ status: 201, body: { ok: true } }])
  await client(impl).request('POST', '/x', { query: { a: 1, b: undefined }, body: { y: 2 } })
  assert.equal(calls[0].url, 'https://api.example/x?a=1')
  assert.equal(calls[0].init.headers.Authorization, 'Bearer t')
  assert.equal(calls[0].init.body, '{"y":2}')
  assert.equal(calls[0].init.headers['Idempotency-Key'], undefined)
})

test('post sends the Idempotency-Key and the query it is given, and a new key on each 429 retry', async () => {
  // Truto keeps the 429 under the first key, so a retry with that key would get the 429 again.
  const { impl, calls } = fakeFetch([
    { status: 429, body: '', headers: { 'Retry-After': '1' } },
    { status: 429, body: '', headers: { 'Retry-After': '1' } },
    { status: 201, body: { id: '1' } },
  ])
  await client(impl).post('/proxy/notes', { a: 1 }, { query: { integrated_account_id: 'acc' }, idempotencyKey: 'k-1' })
  assert.deepEqual(calls.map((c) => c.init.headers['Idempotency-Key']), ['k-1', 'k-1-retry1', 'k-1-retry2'])
  for (const call of calls) assert.equal(call.url, 'https://api.example/proxy/notes?integrated_account_id=acc')
})

test('an error keeps the status and the API\'s message', async () => {
  const { impl } = fakeFetch([{ status: 400, body: { statusCode: 400, error: 'Bad Request', message: 'nope' } }])
  await assert.rejects(client(impl).get('/x'), (error) => error instanceof TrutoApiError && error.status === 400 && /: nope$/.test(error.message))
})

test('a non-JSON error body is shown as text', async () => {
  const { impl } = fakeFetch([{ status: 400, body: 'Bad request' }])
  await assert.rejects(client(impl).get('/x'), /400 to GET \/x: Bad request/)
})

test('a read is tried again after a 502, 503 or 504, with short waits, then gives up after 3 tries', async () => {
  for (const status of [502, 503, 504]) {
    const waits = []
    const { impl, calls } = fakeFetch([{ status, body: 'down' }, { status, body: 'down' }, { status, body: 'Bad gateway' }])
    await assert.rejects(client(impl, async (ms) => waits.push(ms)).get('/x'), new RegExp(`${status} to GET /x: Bad gateway`))
    assert.deepEqual(waits, [250, 750])
    assert.equal(calls.length, 3)
  }
  const { impl, calls } = fakeFetch([{ status: 503, body: '' }, { body: { ok: true } }])
  assert.deepEqual(await client(impl).get('/x'), { ok: true })
  assert.equal(calls.length, 2)
})

test('a read sent as POST is tried again after an outage only when it says it is safe to repeat', async () => {
  const { impl, calls } = fakeFetch([{ status: 503, body: '' }, { body: { results: [] } }])
  await client(impl).post('/proxy/notes-batch-read', { inputs: [] }, { safeToRepeat: true })
  assert.equal(calls.length, 2)
  const plain = fakeFetch([{ status: 503, body: 'down' }])
  await assert.rejects(client(plain.impl).post('/proxy/notes', {}), /503 to POST/)
  assert.equal(plain.calls.length, 1)
})

test('a write with an idempotency key is never sent again after a 502, 503 or 504, with any key', async () => {
  // The note may be written before the outage, and Truto keeps the error under
  // its key: a retry with a new key could write a second note.
  for (const status of [502, 503, 504]) {
    const { impl, calls } = fakeFetch([{ status, body: { statusCode: status, message: 'down' } }, { status: 201, body: { id: 'second' } }])
    await assert.rejects(client(impl).post('/proxy/notes', { a: 1 }, { idempotencyKey: 'k-1' }), (error) => error.status === status)
    assert.equal(calls.length, 1)
  }
})

test('a write with an idempotency key is sent once more, with the same key, only when it never reached Truto', async () => {
  const keys = []
  for (const cause of [{ code: 'ECONNREFUSED' }, { code: 'ENOTFOUND' }, { code: 'EAI_AGAIN' }, Object.assign(new AggregateError([{ code: 'ECONNREFUSED' }, { code: 'ECONNREFUSED' }]), {})]) {
    let tries = 0
    keys.length = 0
    const impl = async (url, init) => {
      keys.push(init.headers['Idempotency-Key'])
      if (++tries === 1) throw new TypeError('fetch failed', { cause })
      return new Response(JSON.stringify({ id: '1' }), { status: 201 })
    }
    assert.deepEqual(await client(impl).post('/proxy/notes', {}, { idempotencyKey: 'k-1' }), { id: '1' })
    assert.deepEqual(keys, ['k-1', 'k-1'])
  }

  // A reset, a socket closed mid-answer, or no cause: the write may be running in Truto still.
  for (const cause of [{ code: 'ECONNRESET' }, { code: 'UND_ERR_SOCKET' }, undefined]) {
    keys.length = 0
    const impl = async (url, init) => {
      keys.push(init.headers['Idempotency-Key'])
      throw new TypeError('fetch failed', cause ? { cause } : undefined)
    }
    await assert.rejects(client(impl).post('/proxy/notes', {}, { idempotencyKey: 'k-1' }), (error) => error.network)
    assert.deepEqual(keys, ['k-1'])
  }

  // A second network error is not tried again; a write without a key never is.
  const always = async (url, init) => {
    keys.push(init.headers['Idempotency-Key'])
    throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } })
  }
  keys.length = 0
  await assert.rejects(client(always).post('/proxy/notes', {}, { idempotencyKey: 'k-2' }), (error) => error.network && /Could not reach Truto for POST \/proxy\/notes: ECONNREFUSED/.test(error.message))
  assert.deepEqual(keys, ['k-2', 'k-2'])
  keys.length = 0
  await assert.rejects(client(always).post('/proxy/notes', {}), (error) => error.network)
  assert.deepEqual(keys, [undefined])
})

test('a read is tried again after a network error, up to 3 tries', async () => {
  let tries = 0
  const impl = async () => {
    if (++tries < 3) throw new TypeError('fetch failed')
    return new Response('{"ok":true}', { status: 200 })
  }
  assert.deepEqual(await client(impl).get('/x'), { ok: true })
  assert.equal(tries, 3)
})

test('a plan limit (429 with truto_error_code, or 402) is never tried again', async () => {
  for (const answer of [{ status: 429, body: { statusCode: 429, message: 'limit', truto_error_code: 'free_plan_call_limit' } }, { status: 402, body: { statusCode: 402, message: 'pay' } }]) {
    const { impl, calls } = fakeFetch([answer, { body: {} }])
    await assert.rejects(client(impl).get('/x'), (error) => error.status === answer.status)
    assert.equal(calls.length, 1)
  }
})

test('an error says whether the app or Truto refused, its plan-limit code and the account it was for', async () => {
  const { impl } = fakeFetch([{ status: 401, body: { statusCode: 401, message: 'expired', truto_is_remote_error: true } }])
  await assert.rejects(client(impl).get('/proxy/x', { integrated_account_id: 'acc' }), (error) => error.remote === true && error.accountId === 'acc' && error.code === null)
  const limit = fakeFetch([{ status: 429, body: { truto_error_code: 'plan_daily_limit' } }])
  await assert.rejects(client(limit.impl).get('/x'), (error) => error.remote === false && error.code === 'plan_daily_limit')
})

test('retries a 429 after Retry-After, and gives up after 3 tries', async () => {
  const waits = []
  const { impl, calls } = fakeFetch([
    { status: 429, body: '', headers: { 'Retry-After': '2' } },
    { status: 429, body: '', headers: { 'Retry-After': '3' } },
    { status: 429, body: { message: 'slow down' } },
  ])
  await assert.rejects(client(impl, async (ms) => waits.push(ms)).get('/x'), /429 to GET \/x: slow down/)
  assert.deepEqual(waits, [2000, 3000])
  assert.equal(calls.length, 3)
})

test('a call with no answer within the time limit fails once, even a read, and is marked timed out', async () => {
  let calls = 0
  // Never answers; ends only when the client's signal gives up.
  const hanging = (url, init) => {
    calls++
    // The timer keeps Node's event loop alive: AbortSignal.timeout's own timer does not, so the runner would cancel the test.
    return new Promise((_, reject) => { const alive = setTimeout(() => {}, 60_000); init.signal.addEventListener('abort', () => { clearTimeout(alive); reject(init.signal.reason) }) })
  }
  const waits = []
  const slow = createTrutoClient({ token: 't', apiUrl: 'https://api.example', fetchImpl: hanging, sleep: async (ms) => waits.push(ms), timeoutMs: 200 })
  await assert.rejects(slow.get('/x'), (error) => error instanceof TrutoApiError && error.network && error.timedOut && /GET \/x: no answer within 0.2 s$/.test(error.message))
  assert.equal(calls, 1)
  assert.deepEqual(waits, [])
})

test('reads Retry-After as seconds or a date, within a minute', () => {
  assert.equal(retryAfterMs('5'), 5000)
  assert.equal(retryAfterMs(null), 1000)
  assert.equal(retryAfterMs('3600'), 60_000)
  assert.equal(retryAfterMs(new Date(10_000).toUTCString(), 0), 10_000)
})

test('listAll follows next_cursor and stops at max', async () => {
  const { impl, calls } = fakeFetch([
    { body: { result: [1, 2], next_cursor: 'c1' } },
    { body: { result: [3, 4], next_cursor: 'c2' } },
  ])
  assert.deepEqual(await client(impl).listAll('/l', { f: 1 }, { max: 3 }), [1, 2, 3])
  assert.equal(calls.length, 2)
  assert.match(calls[1].url, /f=1&next_cursor=c1/)
})

test('redact hides the secret part of an MCP URL', () => {
  assert.equal(redact('https://api.truto.one/mcp/trtmcp_05daecaf-4365_9f86d081884c7d659a2f'), 'https://api.truto.one/mcp/trtmcp_…9a2f')
  assert.equal(redact('short'), '…')
})

test('loadConfig needs the token, trims the URL and fills defaults', () => {
  assert.throws(() => loadConfig({}), /TRUTO_API_TOKEN is not set/)
  const config = loadConfig({ TRUTO_API_TOKEN: ' t ', TRUTO_API_URL: 'https://x/' })
  assert.deepEqual(config, { token: 't', apiUrl: 'https://x', tenantId: 'northwind-dental', businessName: 'Northwind Dental', webhookSecret: '', dataFile: '.data/accounts.json', port: 3000 })
})
