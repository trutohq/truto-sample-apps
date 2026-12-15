// Runs the API on plain Node, on 127.0.0.1, through the same code the Worker runs.

import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startServer } from '../src/node-server.mjs'
import { handle, keysMatch } from '../src/worker.mjs'
import { RESOURCES, SCHEMAS } from '../src/openapi.mjs'
import { schemaErrors } from './schema-check.mjs'

const KEY = 'test-key-123'
let server
let base

before(async () => {
  server = await startServer({ port: 0, env: { DEMO_API_KEY: KEY } })
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

async function call(path, { method = 'GET', key = KEY, body } = {}) {
  const headers = key === null ? {} : { authorization: `Bearer ${key}` }
  const response = await fetch(base + path, { method, headers, body })
  return { status: response.status, headers: response.headers, body: await response.json() }
}

function assertError(result, status, code) {
  assert.equal(result.status, status, JSON.stringify(result.body))
  assert.equal(result.body.error.code, code)
  assert.equal(typeof result.body.error.message, 'string')
  assert.deepEqual(Object.keys(result.body), ['error'])
}

test('lists every resource as pages that match the schema, and gets each record by id', async () => {
  for (const resource of RESOURCES) {
    const path = `/${resource.api}/v1/${resource.path}`
    let cursor = null
    const seen = []
    do {
      const query = cursor ? `?limit=100&cursor=${cursor}` : '?limit=100'
      const page = await call(path + query)
      assert.equal(page.status, 200)
      assert.deepEqual(Object.keys(page.body).sort(), ['data', 'next_cursor'])
      for (const record of page.body.data) {
        assert.deepEqual(schemaErrors(record, SCHEMAS[resource.schema]), [])
      }
      seen.push(...page.body.data)
      cursor = page.body.next_cursor
    } while (cursor)
    const one = await call(`${path}/${seen[0].id}`)
    assert.equal(one.status, 200)
    assert.deepEqual(one.body, { data: seen[0] })
  }
})

test('pages follow next_cursor with no gaps or repeats, and the last page has null', async () => {
  const ids = []
  let cursor = null
  let pages = 0
  do {
    const page = await call(`/crm/v1/contacts?limit=25${cursor ? `&cursor=${cursor}` : ''}`)
    ids.push(...page.body.data.map((c) => c.id))
    cursor = page.body.next_cursor
    pages++
  } while (cursor)
  assert.equal(pages, 5)
  assert.equal(new Set(ids).size, 120)
  const first = await call('/crm/v1/contacts')
  assert.equal(first.body.data.length, 25, 'default limit is 25')
})

test('filters narrow the list', async () => {
  const byCompany = await call('/crm/v1/contacts?company_id=com_001&limit=100')
  assert.ok(byCompany.body.data.length > 0)
  assert.ok(byCompany.body.data.every((c) => c.company_id === 'com_001'))

  const won = await call('/crm/v1/deals?stage=won&limit=100')
  assert.ok(won.body.data.every((d) => d.stage === 'won' && d.status === 'won'))

  const someone = (await call('/hr/v1/employees?limit=1')).body.data[0]
  const search = await call(`/hr/v1/employees?q=${someone.last_name.toUpperCase()}&limit=100`)
  assert.ok(search.body.data.some((e) => e.id === someone.id))
  assert.ok(search.body.data.every((e) => `${e.first_name} ${e.last_name} ${e.work_email}`.toLowerCase().includes(someone.last_name.toLowerCase())))

  const none = await call('/crm/v1/contacts?email=nobody@nowhere.example')
  assert.deepEqual(none.body, { data: [], next_cursor: null })
})

test('refuses a request without a key, with a wrong key, or with another scheme', async () => {
  assertError(await call('/crm/v1/contacts', { key: null }), 401, 'unauthorized')
  assertError(await call('/crm/v1/contacts', { key: 'wrong' }), 401, 'unauthorized')
  assertError(await call('/crm/v1/contacts', { key: `${KEY}x` }), 401, 'unauthorized')
  const basic = await fetch(`${base}/crm/v1/contacts`, { headers: { authorization: `Basic ${btoa(`${KEY}:`)}` } })
  assert.equal(basic.status, 401)
  assert.equal(basic.headers.get('www-authenticate'), 'Bearer')
})

test('the key check compares in plain JavaScript on Node', async () => {
  assert.equal(await keysMatch('abc', 'abc'), true)
  assert.equal(await keysMatch('abc', 'abd'), false)
  assert.equal(await keysMatch('', 'abc'), false)
})

test('answers 503 when the server has no key set', async () => {
  const response = await handle(new Request('http://x/crm/v1/contacts', { headers: { authorization: 'Bearer anything' } }), {})
  assertError({ status: response.status, body: await response.json() }, 503, 'not_configured')
})

test('refuses every write with 405', async () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const result = await call('/crm/v1/contacts/con_001', { method, body: method === 'DELETE' ? undefined : '{}' })
    assertError(result, 405, 'method_not_allowed')
    assert.equal(result.headers.get('allow'), 'GET')
  }
  assertError(await call('/hr/v1/employees', { method: 'POST', body: '{}' }), 405, 'method_not_allowed')
})

test('refuses unknown, repeated or bad query parameters with 400', async () => {
  assertError(await call('/crm/v1/contacts?colour=red'), 400, 'unknown_parameter')
  assertError(await call('/crm/v1/contacts?limit=5&limit=6'), 400, 'repeated_parameter')
  assertError(await call('/crm/v1/contacts?limit=0'), 400, 'invalid_limit')
  assertError(await call('/crm/v1/contacts?limit=101'), 400, 'invalid_limit')
  assertError(await call('/crm/v1/contacts?limit=ten'), 400, 'invalid_limit')
  assertError(await call('/crm/v1/contacts?cursor=not-a-cursor'), 400, 'invalid_cursor')
  assertError(await call('/crm/v1/deals?stage=closed'), 400, 'invalid_filter')
  assertError(await call('/crm/v1/contacts?company_id='), 400, 'invalid_filter')
  assertError(await call('/crm/v1/contacts/con_001?expand=company'), 400, 'unknown_parameter')
  assertError(await call('/crm/v1/contacts/%E0%A4%A'), 400, 'invalid_id')
})

test('answers 404 for an unknown id or path', async () => {
  assertError(await call('/crm/v1/contacts/con_999'), 404, 'not_found')
  assertError(await call('/crm/v1/invoices'), 404, 'not_found')
  assertError(await call('/crm/v2/contacts'), 404, 'not_found')
  assertError(await call('/crm/v1/contacts/con_001/notes'), 404, 'not_found')
})

test('the home page and the OpenAPI document need no key', async () => {
  const home = await call('/', { key: null })
  assert.equal(home.status, 200)
  const doc = await call('/openapi.json', { key: null })
  assert.equal(doc.status, 200)
  assert.equal(doc.body.openapi, '3.1.0')
  assert.equal(doc.body.servers[0].url, base)
})
