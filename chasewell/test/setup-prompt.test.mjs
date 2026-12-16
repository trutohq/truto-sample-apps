// SETUP.md is the prompt that rebuilds Chasewell. These tests keep it true to
// the code: every Truto call the app makes, with every query key it sends, is
// named in it. And they keep it safe to share: no token, MCP URL, account id
// or real address.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { QUICKBOOKS_ACCOUNT_ID } from './seed.mjs'
import { createApp } from '../server/app.mjs'

const SETUP = await readFile(new URL('../SETUP.md', import.meta.url), 'utf8')
const SECRET = 'webhook-secret'
const NOW = Date.parse('2026-12-11T12:00:00Z')
let fake, dir

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'chasewell-setup-'))
  fake = await startFakeTruto({ today: '2026-12-11', now: () => NOW })
})
after(async () => {
  await fake.close()
  await rm(dir, { recursive: true, force: true })
})

// A path segment with a digit in it is an id: /proxy/notes/123 is /proxy/notes/{id}.
const shape = (path) =>
  path
    .split('/')
    .map((s) => (/\d/.test(s) ? '{id}' : s))
    .join('/')

// The calls SETUP.md names, in backticks, with {anything} read as {id}.
function namedCalls(text) {
  return new Set([...text.matchAll(/`(GET|POST|PUT|PATCH|DELETE) (\/[^`\s]*)`/g)].map(([, m, p]) => `${m} ${p.replace(/\{[^}]+\}/g, '{id}')}`))
}

// Every route the app has, and how to drive it so it makes every Truto call it can.
function drivers(request) {
  const LOCAL = { Host: '127.0.0.1:3000' }
  const get = (path) => request(path, { headers: LOCAL })
  const send = (method, path, body) =>
    request(path, { method, headers: { ...LOCAL, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  return {
    'ALL /api/*': () => get('/api/no-such-route'),
    'GET /api/under-the-hood': () => get('/api/under-the-hood'),
    'GET /api/accounts': () => get('/api/accounts'),
    'POST /api/link-token': async () => {
      await send('POST', '/api/link-token', {})
      await send('POST', '/api/link-token', { integrated_account_id: QUICKBOOKS_ACCOUNT_ID })
    },
    // Deletes the QuickBooks account, then puts it back in the stand-in, so the routes after it still read both apps.
    'DELETE /api/accounts/:id': async () => {
      const res = await send('DELETE', `/api/accounts/${encodeURIComponent(QUICKBOOKS_ACCOUNT_ID)}`)
      assert.equal(res.status, 200)
      assert.equal(fake.restore('quickbooks'), true)
    },
    // Only under `npm run demo`, and it calls no Truto: here it answers 404.
    'POST /api/demo/connect': async () => assert.equal((await send('POST', '/api/demo/connect', { integration: 'hubspot' })).status, 404),
    'GET /api/collections': () => get('/api/collections'),
    'POST /api/customers/:id/reminders': async () => {
      const collections = await (await get('/api/collections')).json()
      const customer = collections.customers.find((c) => c.contact)
      assert.ok(customer, 'the stand-in has a customer with a HubSpot contact')
      const res = await send('POST', `/api/customers/${encodeURIComponent(customer.id)}/reminders`)
      assert.equal(res.status, 200)
    },
    'POST /api/mcp': async () => assert.equal((await send('POST', '/api/mcp')).status, 200),
    'DELETE /api/mcp': async () => assert.equal((await send('DELETE', '/api/mcp')).status, 200),
    'POST /webhooks/truto': () => {
      const body = JSON.stringify({ id: 'e1', event: 'integrated_account:active', payload: { id: 'a1', tenant_id: 'northwind-dental' } })
      const v = createHmac('sha256', SECRET).update(body).digest('base64url')
      return request('/webhooks/truto', { method: 'POST', body, headers: { 'X-Truto-Signature': `format=sha256,v=${v}` } })
    },
  }
}

test('SETUP.md names every Truto call the app makes, and every query key it sends', async () => {
  const app = createApp({
    config: { token: VALID_TOKEN, apiUrl: fake.url, tenantId: 'northwind-dental', businessName: 'Northwind Dental', webhookSecret: SECRET, dataFile: join(dir, 'accounts.json') },
    now: () => NOW,
    sleep: async () => {},
    log: () => {},
  })
  const routes = [...new Set(app.routes.map((r) => `${r.method} ${r.path}`))]
  const drive = drivers((path, init) => app.request(path, init))
  // A new route fails here until it is driven, so its calls are checked too.
  assert.deepEqual(routes.filter((r) => !drive[r]), [], 'routes this test does not drive')
  assert.deepEqual(Object.keys(drive).filter((r) => !routes.includes(r)), [], 'drivers for routes the app no longer has')
  for (const route of routes) await drive[route]()

  const made = new Map()
  for (const call of fake.state.calls) {
    const key = `${call.method} ${shape(call.path)}`
    made.set(key, new Set([...(made.get(key) || []), ...Object.keys(call.query)]))
  }
  assert.ok(made.size >= 8, `the app made its Truto calls (${[...made.keys()].join(', ')})`)
  const named = namedCalls(SETUP)
  assert.deepEqual([...made.keys()].filter((call) => !named.has(call)), [], 'Truto calls SETUP.md does not name')
  const keys = new Set([...made.values()].flatMap((s) => [...s]))
  assert.deepEqual([...keys].filter((k) => !SETUP.includes(`\`${k}`)), [], 'query keys SETUP.md does not name')
})

// The email addresses SETUP.md may hold: the reserved example domains, and Truto's support address.
const EXAMPLE_DOMAIN = /(^|\.)example\.(com|org|net)$/i
const ALLOWED_EMAILS = new Set(['support@truto.one'])

function secretsIn(text) {
  const found = []
  for (const [address, domain] of text.matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g)) {
    if (!EXAMPLE_DOMAIN.test(domain) && !ALLOWED_EMAILS.has(address.toLowerCase())) found.push(`email ${address}`)
  }
  const patterns = {
    'MCP token': /trtmcp_[A-Za-z0-9_]{8,}/g,
    'link token': /trtlnk_[A-Za-z0-9_]{8,}/g,
    'id (uuid)': /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
    'MCP URL': /https?:\/\/[^\s)`'"]*\/mcp\/[A-Za-z0-9_-]{8,}/g,
    'API key': /\b(sk|pk|rk)[-_](live|test)?[-_]?[A-Za-z0-9]{16,}/g,
    'Bearer value': /Bearer\s+(?!<)[A-Za-z0-9._-]{16,}/g,
    'long hex secret': /\b[0-9a-f]{32,}\b/gi,
  }
  for (const [name, re] of Object.entries(patterns)) for (const [match] of text.matchAll(re)) found.push(`${name} ${match}`)
  return found
}

test('SETUP.md holds no token, MCP URL, account id or real address, only placeholders', () => {
  assert.deepEqual(secretsIn(SETUP), [])
  for (const placeholder of ['<YOUR_TRUTO_API_KEY>', '<YOUR_TENANT_ID>', '<YOUR_COMPANY>']) assert.ok(SETUP.includes(placeholder), placeholder)
})

test('the scan finds what it looks for', () => {
  const planted = [
    'pat@northwind-dental.com',
    `trtmcp_production_${'0'.repeat(20)}`,
    'trtlnk_abcdefgh1234',
    '1ba1f401-7183-47c5-9e39-e8e257e3c795',
    'https://api.truto.one/mcp/abcdefgh12345678',
    `Bearer ${'a'.repeat(24)}`,
  ]
  for (const value of planted) assert.equal(secretsIn(`x ${value} x`).length, 1, value)
  assert.deepEqual(secretsIn('pat@clinic.example.com, a@example.org, b@example.net, support@truto.one, Bearer <YOUR_TRUTO_API_KEY>'), [])
})
