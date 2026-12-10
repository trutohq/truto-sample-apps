import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startFakeTruto, sampleAccounts, VALID_TOKEN } from './fake-truto.mjs'
import { createApp, MCP_SERVER_NAME } from '../src/server.mjs'
import { verifySignature } from '../src/webhooks.mjs'
import { contactsWithOpenInvoices, readHubSpotContact, readQuickBooksCustomer, readQuickBooksInvoice } from '../src/integrations.mjs'

const SECRET = 'webhook-secret'
const NOW = Date.parse('2026-12-10T00:00:00Z')
let fake, dir, app, sleeps

async function start(options = {}) {
  if (fake) await fake.close()
  fake = await startFakeTruto({ now: () => NOW, ...options })
  sleeps = []
  app = createApp({
    config: {
      token: options.token || VALID_TOKEN,
      apiUrl: fake.url,
      tenantId: 'northwind-dental',
      webhookSecret: SECRET,
      dataFile: join(dir, `accounts-${Math.random()}.json`),
    },
    now: () => NOW,
    sleep: async (ms) => sleeps.push(ms),
    log: () => {},
  })
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'partner-demo-'))
})
beforeEach(() => start())
after(async () => {
  await fake.close()
  await rm(dir, { recursive: true, force: true })
})

const callsTo = (method, path) => fake.state.calls.filter((c) => c.method === method && c.path === path)
const post = (path, init = {}) => app.request(path, { method: 'POST', ...init })

function signedWebhook(event, secret = SECRET) {
  const body = JSON.stringify(event)
  const v = createHmac('sha256', secret).update(body).digest('base64url')
  return post('/webhooks/truto', { body, headers: { 'Content-Type': 'application/json', 'X-Truto-Signature': `format=sha256,v=${v}` } })
}

describe('Connect apps', () => {
  test('shows a button per app and the tenant\'s accounts, read from Truto', async () => {
    const res = await app.request('/')
    const html = await res.text()
    assert.equal(res.status, 200)
    assert.match(html, /data-integration="hubspot"/)
    assert.match(html, /data-integration="quickbooks"/)
    for (const account of sampleAccounts()) assert.ok(html.includes(account.id.slice(0, 8)))
    assert.match(html, /<td class="status-active">Active<\/td>/)
    assert.equal(callsTo('GET', '/integrated-account')[0].query.tenant_id, 'northwind-dental')
  })

  test('follows next_cursor with the same filter until it is null', async () => {
    await app.request('/')
    const pages = callsTo('GET', '/integrated-account')
    assert.equal(pages.length, 2)
    assert.equal(pages[1].query.tenant_id, 'northwind-dental')
    assert.equal(pages[1].query.next_cursor, '1')
  })

  test('a wrong API token shows Truto\'s 401 on the page', async () => {
    await start({ token: 'wrong' })
    const res = await app.request('/')
    assert.equal(res.status, 502)
    assert.match(await res.text(), /Truto answered 401/)
  })

  test('the link token is made on the server, for the tenant', async () => {
    const res = await post('/api/link-token')
    assert.equal(res.status, 200)
    assert.match((await res.json()).link_token, /^trtlnk_/)
    const [call] = callsTo('POST', '/link-token')
    assert.deepEqual(call.body, { tenant_id: 'northwind-dental' })
    assert.equal(call.headers.authorization, `Bearer ${VALID_TOKEN}`)
  })

  test('serves the connect script, which never holds the API token', async () => {
    const js = await (await app.request('/connect.js')).text()
    assert.match(js, /truto-link-sdk@1\.3\.6/)
    assert.match(js, /\/api\/link-token/)
    assert.ok(!js.includes('TRUTO_API_TOKEN'))
  })
})

describe('Customers', () => {
  test('lists contacts with their unpaid invoices, read through the Proxy API', async () => {
    const [hubspot, quickbooks] = sampleAccounts()
    quickbooks.data.customers = [{ Id: '1', DisplayName: 'Pat Example', PrimaryEmailAddr: { Address: 'PAT@example.com' } }]
    quickbooks.data.invoices = [
      { Id: '9', DocNumber: '1009', Balance: 120, DueDate: '2026-12-01', CustomerRef: { value: '1' } },
      { Id: '10', DocNumber: '1010', Balance: 0, CustomerRef: { value: '1' } },
    ]
    hubspot.data.contacts = [{ id: '101', properties: { firstname: 'Pat', lastname: '<b>Example</b>', email: 'pat@example.com' } }]
    await start({ accounts: [hubspot, quickbooks] })
    const html = await (await app.request('/customers')).text()
    assert.match(html, /#1009: 120\.00<\/span> <span class="muted nowrap">due 2026-12-01/)
    assert.ok(!html.includes('#1010'), 'paid invoices are left out')
    assert.ok(html.includes('&lt;b&gt;Example&lt;/b&gt;'), 'app data is escaped')
    assert.ok(!html.includes('<b>Example</b>'))
    assert.deepEqual(callsTo('GET', '/proxy/invoices')[0].query, { integrated_account_id: quickbooks.id, limit: '100' })
    assert.deepEqual(callsTo('GET', '/proxy/contacts')[0].query, {
      properties: 'email,firstname,lastname,company',
      integrated_account_id: hubspot.id,
      limit: '100',
    }, 'asks HubSpot for the company property the matching reads')
  })

  test('says which app to connect when one is missing', async () => {
    await start({ accounts: [sampleAccounts()[0]] })
    const res = await app.request('/customers')
    assert.equal(res.status, 409)
    assert.match(await res.text(), /Connect QuickBooks first/)
  })

  test('waits for Retry-After on a 429, then tries again', async () => {
    await start({ rateLimitOnce: ['/proxy/contacts'] })
    const res = await app.request('/customers')
    assert.equal(res.status, 200)
    assert.deepEqual(sleeps, [1000])
    assert.equal(callsTo('GET', '/proxy/contacts').length, 2)
  })

  test('the stand-in answers 404 for a resource the account lacks, and the page says so', async () => {
    const [hubspot, quickbooks] = sampleAccounts()
    await start({ accounts: [hubspot, { ...quickbooks, proxy: quickbooks.proxy.filter((r) => r.resource !== 'invoices') }] })
    const res = await app.request('/customers')
    assert.equal(res.status, 502)
    assert.match(await res.text(), /404 to GET \/proxy\/invoices/)
  })
})

describe('matching contacts and invoices', () => {
  test('matches by email first, then by company name, biggest balance first', () => {
    const rows = contactsWithOpenInvoices({
      contacts: [
        readHubSpotContact({ id: 'a', properties: { email: 'a@x.com' } }),
        readHubSpotContact({ id: 'b', properties: { company: 'Acme' } }),
        readHubSpotContact({ id: 'c', properties: { email: 'nobody@x.com' } }),
      ],
      customers: [
        readQuickBooksCustomer({ Id: '1', PrimaryEmailAddr: { Address: 'A@x.com' } }),
        readQuickBooksCustomer({ Id: '2', CompanyName: 'ACME' }),
      ],
      invoices: [
        readQuickBooksInvoice({ Id: 'i1', Balance: 10, CustomerRef: { value: '1' } }),
        readQuickBooksInvoice({ Id: 'i2', Balance: 50, CustomerRef: { value: '2' } }),
      ],
    })
    assert.deepEqual(rows.map((r) => [r.contact.id, r.owed]), [['b', 50], ['a', 10]])
  })
})

describe('Agent access', () => {
  test('creates one read-only server per active account, expiring in 7 days, and shows the URLs once', async () => {
    const res = await post('/api/mcp')
    const html = await res.text()
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    const creates = fake.state.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/mcp'))
    assert.equal(creates.length, 2)
    assert.deepEqual(creates[0].body, { name: MCP_SERVER_NAME, config: { methods: ['read'] }, expires_at: '2026-12-17T00:00:00.000Z' })
    for (const server of fake.state.servers) assert.ok(html.includes(server.token))
    assert.match(html, /claude mcp add --transport http hubspot-/)
  })

  test('creating again replaces its own servers instead of piling them up', async () => {
    for (let i = 0; i < 4; i++) assert.equal((await post('/api/mcp')).status, 200) // a 4th would pass the limit of 3
    for (const account of sampleAccounts()) {
      assert.equal(fake.state.servers.filter((s) => s.integrated_account_id === account.id).length, 1)
    }
  })

  test('leaves servers it did not make alone, and deletes its own', async () => {
    const account = sampleAccounts()[0]
    await fetch(`${fake.url}/integrated-account/${account.id}/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${VALID_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'my-own-agent' }),
    })
    await post('/api/mcp')
    const html = await (await post('/api/mcp/delete')).text()
    assert.match(html, /Deleted 2 MCP servers\./)
    assert.match(await (await post('/api/mcp/delete')).text(), /No MCP servers to delete\./)
    assert.deepEqual(fake.state.servers.map((s) => s.name), ['my-own-agent'])
  })

  test('skips accounts that are not active', async () => {
    const [hubspot, quickbooks] = sampleAccounts()
    await start({ accounts: [hubspot, { ...quickbooks, status: 'needs_reauth' }] })
    await post('/api/mcp')
    assert.deepEqual(fake.state.servers.map((s) => s.integrated_account_id), [hubspot.id])
  })

  test('the stand-in refuses a 4th server on Free, and the page shows the message', async () => {
    const account = sampleAccounts()[0]
    for (const name of ['a', 'b', 'c']) {
      await fetch(`${fake.url}/integrated-account/${account.id}/mcp`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${VALID_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      })
    }
    const res = await post('/api/mcp')
    assert.equal(res.status, 502)
    assert.match(await res.text(), /Maximum of 3 tokens allowed per integrated account/)
  })

  test('the stand-in refuses an account with no described tools ("not yet AI-ready")', async () => {
    await start({ accounts: [{ ...sampleAccounts()[0], proxy: [] }] })
    assert.match(await (await post('/api/mcp')).text(), /not yet AI-ready/)
  })

  test('the stand-in refuses methods that match no tool', async () => {
    await start({ accounts: [{ ...sampleAccounts()[0], proxy: [{ resource: 'contacts', methods: ['create'] }] }] })
    assert.match(await (await post('/api/mcp')).text(), /No tools match methods read/)
  })

  test('the stand-in refuses an expiry less than a minute away', async () => {
    const res = await fetch(`${fake.url}/integrated-account/${sampleAccounts()[0].id}/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${VALID_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'x', expires_at: new Date(NOW + 10_000).toISOString() }),
    })
    assert.equal(res.status, 400)
  })

  test('says to connect an app first when none is active', async () => {
    await start({ accounts: [] })
    const res = await post('/api/mcp')
    assert.equal(res.status, 409)
    assert.match(await res.text(), /Connect an app first/)
  })
})

describe('webhooks', () => {
  const account = { id: '3da3', tenant_id: 'northwind-dental', integration: { name: 'hubspot', config: { label: 'HubSpot' } } }
  const event = (id, name, payload = account) => ({ id, event: name, payload, environment_id: 'e', created_at: 'now', webhook_id: 'w' })

  test('accepts the docs\' test signature and refuses a changed body', () => {
    const body = '{"id":"3a0da6ba-b2d1-473f-957c-51f6825e3623","event":"integrated_account:created","payload":{"id":"79a39d69-e27e-49cb-b9a9-79f5eea7aa26"},"environment_id":"ac15abdc-b38e-47d0-97a2-69194017c177","created_at":"2023-06-16T09:21:22.369Z","webhook_id":"077ec306-5756-43fa-9a06-0cc0da4eabe0"}'
    const header = 'format=sha256,v=8dOQt0Y4aRvpRxnMh8qeHHNl_fPp1q-SnbKKXTWaWyk'
    const secret = '6e17561c-a20c-44ce-b8b5-caff0bf786fe'
    assert.equal(verifySignature(header, secret, Buffer.from(body)), true)
    assert.equal(verifySignature(header, secret, Buffer.from(body.replace('created', 'deleted'))), false)
    assert.equal(verifySignature(undefined, secret, Buffer.from(body)), false)
    assert.equal(verifySignature(header, '', Buffer.from(body)), false)
  })

  test('refuses an unsigned or wrongly signed webhook with 401', async () => {
    assert.equal((await post('/webhooks/truto', { body: '{}' })).status, 401)
    assert.equal((await signedWebhook(event('e0', 'integrated_account:active'), 'other-secret')).status, 401)
  })

  test('saves an account when it becomes active, and marks it for reconnecting on an authentication error', async () => {
    assert.equal((await (await signedWebhook(event('e1', 'integrated_account:active'))).json()).result, 'active')
    let html = await (await app.request('/')).text()
    assert.ok(html.includes('3da3'))
    await signedWebhook(event('e2', 'integrated_account:authentication_error'))
    html = await (await app.request('/')).text()
    assert.match(html, /<td class="status-reconnect">Reconnect<\/td>/)
    await signedWebhook(event('e3', 'integrated_account:reactivated'))
    html = await (await app.request('/')).text()
    assert.ok(!html.includes('>Reconnect<'))
  })

  test('drops a repeated delivery of the same event id', async () => {
    await signedWebhook(event('e1', 'integrated_account:active'))
    assert.equal((await (await signedWebhook(event('e1', 'integrated_account:active'))).json()).result, 'duplicate')
  })

  test('ignores another tenant\'s accounts', async () => {
    const res = await signedWebhook(event('e4', 'integrated_account:active', { ...account, tenant_id: 'someone-else' }))
    assert.equal((await res.json()).result, 'ignored')
  })

  test('keeps its record readable only by its owner', async () => {
    const file = join(dir, 'owner-only.json')
    const local = createApp({ config: { token: VALID_TOKEN, apiUrl: fake.url, tenantId: 'northwind-dental', webhookSecret: SECRET, dataFile: file }, log: () => {} })
    const body = JSON.stringify(event('e5', 'integrated_account:active'))
    const v = createHmac('sha256', SECRET).update(body).digest('base64url')
    await local.request('/webhooks/truto', { method: 'POST', body, headers: { 'X-Truto-Signature': `format=sha256,v=${v}` } })
    assert.equal((await stat(file)).mode & 0o777, 0o600)
    assert.ok(JSON.parse(await readFile(file, 'utf8')).accounts['3da3'])
  })
})
