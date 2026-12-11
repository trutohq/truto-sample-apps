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
  const { impl } = fakeFetch([{ status: 502, body: 'Bad gateway' }])
  await assert.rejects(client(impl).get('/x'), /502 to GET \/x: Bad gateway/)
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
