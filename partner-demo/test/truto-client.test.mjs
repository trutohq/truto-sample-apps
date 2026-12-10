import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createTrutoClient, redact, TrutoApiError } from '../src/truto.mjs'
import { loadConfig } from '../src/config.mjs'

function fakeFetch(responses) {
  const calls = []
  const impl = async (url, init) => {
    calls.push({ url: String(url), init })
    const { status = 200, body } = responses.shift()
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
  }
  return { impl, calls }
}

test('sends the Bearer token and JSON body, and drops empty query values', async () => {
  const { impl, calls } = fakeFetch([{ status: 201, body: { ok: true } }])
  const truto = createTrutoClient({ token: 't', apiUrl: 'https://api.example', fetchImpl: impl })
  await truto.request('POST', '/x', { query: { a: 1, b: undefined }, body: { y: 2 } })
  assert.equal(calls[0].url, 'https://api.example/x?a=1')
  assert.equal(calls[0].init.headers.Authorization, 'Bearer t')
  assert.equal(calls[0].init.body, '{"y":2}')
})

test('an error keeps the status and the API\'s message', async () => {
  const { impl } = fakeFetch([{ status: 400, body: { statusCode: 400, error: 'Bad Request', message: 'nope' } }])
  const truto = createTrutoClient({ token: 't', apiUrl: 'https://api.example', fetchImpl: impl })
  await assert.rejects(truto.get('/x'), (error) => error instanceof TrutoApiError && error.status === 400 && /: nope$/.test(error.message))
})

test('a non-JSON error body is shown as text', async () => {
  const { impl } = fakeFetch([{ status: 502, body: 'Bad gateway' }])
  const truto = createTrutoClient({ token: 't', apiUrl: 'https://api.example', fetchImpl: impl })
  await assert.rejects(truto.get('/x'), /502 to GET \/x: Bad gateway/)
})

test('listAll follows next_cursor and stops at max', async () => {
  const { impl, calls } = fakeFetch([
    { body: { result: [1, 2], next_cursor: 'c1' } },
    { body: { result: [3, 4], next_cursor: 'c2' } },
  ])
  const truto = createTrutoClient({ token: 't', apiUrl: 'https://api.example', fetchImpl: impl })
  assert.deepEqual(await truto.listAll('/l', {}, { max: 3 }), [1, 2, 3])
  assert.equal(calls.length, 2)
  assert.match(calls[1].url, /next_cursor=c1/)
})

test('redact hides the secret part of an MCP URL', () => {
  const url = 'https://api.truto.one/mcp/trtmcp_05daecaf-4365-42e8-8370-8b8b3a0a4d4e_9f86d081884c7d659a2f'
  assert.equal(redact(url), 'https://api.truto.one/mcp/trtmcp_…9a2f')
  assert.equal(redact('short'), '…')
})

test('loadConfig trims the URL and fills defaults', () => {
  const config = loadConfig({ TRUTO_API_TOKEN: ' t ', TRUTO_API_URL: 'https://x/' })
  assert.deepEqual(config, { token: 't', apiUrl: 'https://x', tenantId: 'northwind-dental', serversFile: '.mcp-servers.json' })
})
