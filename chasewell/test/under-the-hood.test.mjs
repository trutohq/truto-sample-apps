import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { HUBSPOT_ACCOUNT_ID, QUICKBOOKS_ACCOUNT_ID } from './seed.mjs'
import { createApp } from '../server/app.mjs'
import { createRedactor, HIDDEN, routeOf } from '../server/underTheHood.mjs'

const SECRET = 'webhook-secret-value'
const TODAY = '2026-12-11'
const NOW = Date.parse(`${TODAY}T12:00:00Z`)
let fake, dir, app

// `change(url, init, response)` may answer instead of the stand-in, to give
// answers the stand-in does not: nested secrets, an error that echoes one.
async function start({ change, ...options } = {}) {
  if (fake) await fake.close()
  fake = await startFakeTruto({ today: TODAY, now: () => NOW, ...options })
  const fetchImpl = async (url, init) => {
    const response = await fetch(url, init)
    return (change && (await change(new URL(url), init, response))) || response
  }
  app = createApp({
    config: { token: VALID_TOKEN, apiUrl: fake.url, tenantId: 'northwind-dental', businessName: 'Northwind Dental', webhookSecret: SECRET, dataFile: join(dir, `a-${Math.random()}.json`) },
    fetchImpl,
    now: () => NOW,
    sleep: async () => {},
    log: () => {},
  })
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'chasewell-uth-'))
})
beforeEach(() => start())
after(async () => {
  await fake.close()
  await rm(dir, { recursive: true, force: true })
})

const call = (method, path, body) =>
  app.request(path, { method, headers: { Host: '127.0.0.1:3000', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }))
const drawer = async () => (await call('GET', '/api/under-the-hood')).body.requests
const jsonAnswer = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

// Everything that must never reach the drawer.
function assertNoSecret(requests, extra = []) {
  const text = JSON.stringify(requests)
  for (const secret of [VALID_TOKEN, SECRET, 'trtmcp_', 'trtlnk_', 'Bearer ', '/mcp/trtmcp', 'oauth-access-1234', 'oauth-refresh-5678', ...extra]) {
    assert.ok(!text.includes(secret), `the drawer holds "${secret}"`)
  }
}

describe('under the hood', () => {
  test('records the Truto calls behind GET /api/collections, with the app, time and a sample', async () => {
    await call('GET', '/api/collections')
    const [request] = await drawer()
    assert.equal(request.route, 'GET /api/collections')
    assert.equal(request.status, 200)
    const paths = request.calls.map((c) => `${c.method} ${c.path}`)
    for (const p of ['GET /integrated-account', 'GET /proxy/contacts', 'GET /proxy/customers', 'GET /proxy/invoices']) assert.ok(paths.includes(p), p)
    const invoices = request.calls.find((c) => c.path === '/proxy/invoices')
    assert.deepEqual(invoices.account, { id: QUICKBOOKS_ACCOUNT_ID, app: 'QuickBooks Online' })
    assert.equal(invoices.query.integrated_account_id, QUICKBOOKS_ACCOUNT_ID)
    assert.equal(invoices.status, 200)
    assert.equal(typeof invoices.ms, 'number')
    assert.ok(invoices.records > 0)
    assert.ok(invoices.sample.DocNumber)
    const contacts = request.calls.find((c) => c.path === '/proxy/contacts')
    assert.equal(contacts.account.app, 'HubSpot')
    assert.ok(request.calls.some((c) => c.method === 'POST' && c.path === '/proxy/notes-batch-read'))
  })

  test('the route itself is not recorded, and a reminder is recorded under one generic route', async () => {
    const { body } = await call('GET', '/api/collections')
    await call('GET', '/api/under-the-hood')
    const customer = body.customers.find((c) => c.contact)
    await call('POST', `/api/customers/${customer.id}/reminders`)
    const routes = (await drawer()).map((r) => r.route)
    assert.deepEqual(routes, ['POST /api/customers/:id/reminders', 'GET /api/collections'])
    const [write] = (await drawer())[0].calls.filter((c) => c.path === '/proxy/notes')
    assert.equal(write.method, 'POST')
    assert.equal(write.idempotent, true)
    assert.equal(write.account.id, HUBSPOT_ACCOUNT_ID)
  })

  test('records a 429 and its retry, and a failed call with its status', async () => {
    await start({ rateLimitOnce: ['/proxy/invoices'] })
    await call('GET', '/api/collections')
    const invoices = (await drawer())[0].calls.filter((c) => c.path === '/proxy/invoices')
    assert.deepEqual(invoices.map((c) => [c.status, c.retry]), [[429, false], [200, true]])

    fake.state.accounts.find((a) => a.id === QUICKBOOKS_ACCOUNT_ID).proxy = [{ resource: 'customers', methods: ['list', 'get'] }]
    const failed = await call('GET', '/api/collections?fresh=1')
    assert.equal(failed.status, 502)
    const [request] = await drawer()
    assert.equal(request.status, 502)
    const refused = request.calls.find((c) => c.path === '/proxy/invoices')
    assert.equal(refused.status, 400)
    assert.equal(refused.ok, false)
    assert.match(JSON.stringify(refused.sample), /Method list is not defined/)
  })

  test('records a network error, and each try of a read after it', async () => {
    await start({ change: (url) => { if (url.pathname === '/proxy/customers') throw new TypeError('fetch failed') } })
    const answer = await call('GET', '/api/collections')
    assert.equal(answer.status, 502)
    assert.equal(answer.body.code, 'truto_down')
    const failed = (await drawer())[0].calls.filter((c) => c.path === '/proxy/customers')
    assert.deepEqual(failed.map((c) => [c.status, c.ok, c.retry]), [['network error', false, false], ['network error', false, true], ['network error', false, true]])
  })

  test('never holds a secret: link tokens, MCP URLs, nested OAuth tokens, or an error that echoes one', async () => {
    await start({
      change: async (url, init, response) => {
        // An account list whose records carry a nested OAuth token, as an integrated account's context can.
        if (url.pathname === '/integrated-account' && init.method === 'GET') {
          const page = await response.clone().json()
          return jsonAnswer(200, { ...page, result: page.result.map((a) => ({ ...a, context: { oauth: { token: { access_token: 'oauth-access-1234', refresh_token: 'oauth-refresh-5678' } } }, nested: [{ deeper: { access_token: 'oauth-access-1234' } }] })) })
        }
        // An MCP list whose records carry their token and URL.
        if (/\/mcp$/.test(url.pathname) && init.method === 'GET') {
          const page = await response.clone().json()
          return jsonAnswer(200, { ...page, result: page.result.map((s) => ({ ...s, token: `trtmcp_${'b'.repeat(64)}`, url: `${fake.url}/mcp/trtmcp_${'b'.repeat(64)}` })) })
        }
        // A note write refused with an answer that echoes the API token and an MCP URL.
        if (url.pathname === '/proxy/notes' && init.method === 'POST') {
          return jsonAnswer(400, { message: `Bad request for Bearer ${VALID_TOKEN}`, detail: { seen: `${fake.url}/mcp/trtmcp_${'c'.repeat(64)}`, secret: SECRET } })
        }
      },
    })
    await call('GET', '/api/accounts')
    await call('POST', '/api/link-token', {})
    await call('POST', '/api/link-token', { integrated_account_id: HUBSPOT_ACCOUNT_ID })
    const created = await call('POST', '/api/mcp')
    assert.equal(created.status, 200)
    await call('DELETE', '/api/mcp')
    const { body } = await call('GET', '/api/collections')
    const failed = await call('POST', `/api/customers/${body.customers.find((c) => c.contact).id}/reminders`)
    assert.equal(failed.status, 502)

    const requests = await drawer()
    assertNoSecret(requests, created.body.servers.map((s) => s.url))
    // The calls are still there, with hidden values in place of the secrets.
    const links = requests.filter((r) => r.route === 'POST /api/link-token').map((r) => r.calls.find((c) => c.path === '/link-token'))
    assert.equal(links.length, 2)
    for (const link of links) assert.deepEqual(link.sample, { link_token: HIDDEN })
    const mcp = requests.find((r) => r.route === 'POST /api/mcp').calls.find((c) => c.method === 'POST')
    assert.equal(mcp.sample.url, HIDDEN)
    // An ordinary MCP delete path stays readable.
    const del = requests.find((r) => r.route === 'DELETE /api/mcp').calls.find((c) => c.method === 'DELETE')
    assert.match(del.path, /^\/integrated-account\/[^/]+\/mcp\/mcp-\d+$/)
    const listed = requests.find((r) => r.route === 'DELETE /api/mcp').calls.find((c) => c.method === 'GET' && /\/mcp$/.test(c.path) && c.records > 0)
    assert.deepEqual([listed.sample.token, listed.sample.url], [HIDDEN, HIDDEN])
  })
})

describe('the redactor', () => {
  const { redact, sample, secretText } = createRedactor([VALID_TOKEN, SECRET])

  test('hides secret fields and secret values at any depth, and keeps the rest', () => {
    const out = redact({ id: 7, context: { a: 1 }, list: [{ ok: 'fine', api_key: 'x' }], deep: { a: { access_token: 'x', b: 1 } }, note: `see ${VALID_TOKEN}` })
    assert.deepEqual(out, { id: 7, context: HIDDEN, list: [{ ok: 'fine', api_key: HIDDEN }], deep: { a: { access_token: HIDDEN, b: 1 } }, note: HIDDEN })
    // Deeper than 3 levels, a value is summed up, never shown.
    assert.deepEqual(redact({ a: { b: { c: { access_token: 'x' } } } }), { a: { b: { c: '{…}' } } })
    assert.equal(redact(`https://api.truto.one/mcp/abc123`), HIDDEN)
    assert.equal(redact('/integrated-account/1/mcp/2'), '/integrated-account/1/mcp/2')
    assert.ok(secretText('trtlnk_x'))
  })

  test('keeps only the allowed fields of Truto\'s own answers', () => {
    const s = sample('/integrated-account/1/mcp', { result: [{ id: 'm', name: 'chasewell', token: 't', url: 'u', extra: 'e' }], next_cursor: 'x' })
    assert.deepEqual(s, { records: 1, more: true, sample: { id: 'm', name: 'chasewell', token: HIDDEN, url: HIDDEN, extra: HIDDEN } })
  })

  test('cuts long values, long lists and wide records', () => {
    const wide = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i}`, 'x'.repeat(100)]))
    const out = redact({ ...wide, list: [1, 2, 3, 4, 5] })
    assert.equal(Object.keys(out).length, 9)
    assert.equal(out.f0.length, 60)
    assert.equal(out['…'], '5 more fields')
    assert.deepEqual(redact([1, 2, 3, 4, 5]), [1, 2, 3, '… 2 more'])
  })

  test('routes are made generic', () => {
    assert.equal(routeOf('POST', '/api/customers/42/reminders'), 'POST /api/customers/:id/reminders')
    assert.equal(routeOf('GET', '/api/collections'), 'GET /api/collections')
  })
})
