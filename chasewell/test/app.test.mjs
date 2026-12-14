import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { HUBSPOT_ACCOUNT_ID, northwindSeed, QUICKBOOKS_ACCOUNT_ID } from './seed.mjs'
import { createApp } from '../server/app.mjs'
import { MCP_SERVER_NAME } from '../server/mcp.mjs'
import { NOTES_PER_CONTACT } from '../server/hubspot.mjs'
import { verifySignature } from '../server/webhooks.mjs'
import { reminderEmail } from '../shared/reminder.mjs'

const SECRET = 'webhook-secret'
const TODAY = '2026-12-11'
const NOW = Date.parse(`${TODAY}T12:00:00Z`)
let fake, dir, app, sleeps, dataFile

async function start({ token, ...options } = {}) {
  if (fake) await fake.close()
  fake = await startFakeTruto({ today: TODAY, now: () => NOW, ...options })
  sleeps = []
  dataFile = join(dir, `accounts-${Math.random()}.json`)
  app = createApp({
    config: { token: token || VALID_TOKEN, apiUrl: fake.url, tenantId: 'northwind-dental', businessName: 'Northwind Dental', webhookSecret: SECRET, dataFile },
    now: () => NOW,
    sleep: async (ms) => sleeps.push(ms),
    log: () => {},
  })
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'chasewell-'))
})
beforeEach(() => start())
after(async () => {
  await fake.close()
  await rm(dir, { recursive: true, force: true })
})

const callsTo = (method, path) => fake.state.calls.filter((c) => c.method === method && c.path === path)
const json = async (res) => ({ status: res.status, body: await res.json() })
// The browser's Host header on this computer: /api answers only to it.
const LOCAL = { Host: '127.0.0.1:3000' }
const get = (path) => app.request(path, { headers: LOCAL }).then(json)
const post = (path, body) =>
  app.request(path, { method: 'POST', headers: { ...LOCAL, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }).then(json)
const hubspot = () => fake.state.accounts.find((a) => a.id === HUBSPOT_ACCOUNT_ID)
const byName = (collections, name) => collections.customers.find((c) => c.name === name)

describe('connections', () => {
  test('lists both apps with the tenant\'s accounts, read from Truto', async () => {
    const { status, body } = await get('/api/accounts')
    assert.equal(status, 200)
    assert.deepEqual(body.apps.map((a) => [a.integration, a.account?.status]), [['hubspot', 'active'], ['quickbooks', 'active']])
    assert.equal(body.workspace.name, 'Northwind Dental')
    assert.equal(callsTo('GET', '/integrated-account')[0].query.tenant_id, 'northwind-dental')
  })

  test('shows an account Truto marks needs_reauth as reconnect, and an app with no account as not connected', async () => {
    await start({ accounts: northwindSeed({ today: TODAY }).map((a, i) => (i === 0 ? { ...a, status: 'needs_reauth' } : { ...a, tenant_id: 'other' })) })
    const { body } = await get('/api/accounts')
    assert.deepEqual(body.apps.map((a) => a.account?.status ?? null), ['reconnect', null])
  })

  test('a wrong API token answers 502 with Truto\'s 401 message', async () => {
    await start({ token: 'wrong' })
    const { status, body } = await get('/api/accounts')
    assert.equal(status, 502)
    assert.match(body.error, /Truto answered 401/)
  })

  test('makes a link token for the tenant on the server', async () => {
    const { body } = await post('/api/link-token')
    assert.match(body.link_token, /^trtlnk_/)
    assert.deepEqual(callsTo('POST', '/link-token')[0].body, { tenant_id: 'northwind-dental' })
  })

  test('a reconnect link token names only the account, and only the tenant\'s own', async () => {
    const { body } = await post('/api/link-token', { integrated_account_id: QUICKBOOKS_ACCOUNT_ID })
    assert.match(body.link_token, /^trtlnk_/)
    assert.deepEqual(callsTo('POST', '/link-token')[0].body, { integrated_account_id: QUICKBOOKS_ACCOUNT_ID })

    fake.state.accounts.push({ ...northwindSeed({ today: TODAY })[0], id: 'someone-elses', tenant_id: 'other' })
    const refused = await post('/api/link-token', { integrated_account_id: 'someone-elses' })
    assert.equal(refused.status, 404)
    assert.equal(callsTo('POST', '/link-token').length, 1)
  })
})

describe('demo mode', () => {
  test('a real workspace is not marked demo', async () => {
    const { body } = await get('/api/accounts')
    assert.equal(body.workspace.demo, false)
  })

  test('the demo\'s workspace is marked demo', async () => {
    const demo = createApp({
      config: { token: VALID_TOKEN, apiUrl: fake.url, tenantId: 'northwind-dental', businessName: 'Northwind Dental', webhookSecret: SECRET, dataFile, demo: true },
      now: () => NOW,
      log: () => {},
    })
    const body = await demo.request('/api/accounts', { headers: LOCAL }).then((r) => r.json())
    assert.equal(body.workspace.demo, true)
  })
})

// The Final email states each customer's real days overdue, worked out here
// from the due dates Truto returned, not from the app.
const DAY_MS = 86_400_000
const daysLate = (dueDate) => Math.round((Date.parse(`${TODAY}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / DAY_MS)
const dueDaysAgo = (days) => new Date(Date.parse(`${TODAY}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10)

function checkFinalEmails(collections, sender) {
  assert.ok(collections.customers.length > 0)
  for (const customer of collections.customers) {
    const oldest = Math.max(...customer.invoices.map((i) => daysLate(i.dueDate)))
    const email = reminderEmail({ customer: { name: customer.name, firstName: customer.contact?.firstName }, invoices: customer.invoices, sender, tone: 'final' })
    assert.doesNotMatch(email.body, /more than 60 days/, customer.name)
    const unit = oldest === 1 ? 'day' : 'days'
    if (oldest <= 0) assert.match(email.body, /still unpaid:/, customer.name)
    else if (customer.invoices.length === 1) assert.ok(email.body.includes(`is now ${oldest} ${unit} overdue and still unpaid:`), `${customer.name}: ${email.body}`)
    else assert.ok(email.body.includes(`The oldest is now ${oldest} ${unit} overdue:`), `${customer.name}: ${email.body}`)
  }
}

describe('final reminder email', () => {
  test('with the demo data, names each customer\'s real days overdue', async () => {
    const { body } = await get('/api/collections')
    checkFinalEmails(body, 'Northwind Dental')
    // Bayview's only invoice is 3 days late, not 60.
    const bayview = byName(body, 'Bayview Cosmetic Dentistry')
    const email = reminderEmail({ customer: { name: bayview.name }, invoices: bayview.invoices, sender: 'Northwind Dental', tone: 'final' })
    assert.match(email.body, /is now 3 days overdue and still unpaid:/)
  })

  test('with a real business\'s books, names each customer\'s real days overdue', async () => {
    const [hub, qb] = northwindSeed({ today: TODAY })
    const people = [
      ['Barnett Design', 'ap@barnett.example', [['1012', 1, 410]]],
      ['Kim & Ortega Law', 'billing@kimortega.example', [['2001', 14, 1200]]],
      ['Greenleaf Cafe', 'owner@greenleaf.example', [['3001', 45, 300], ['3002', 9, 75.5]]],
      ['Halvorsen Freight', 'ar@halvorsen.example', [['4001', 75, 9800], ['4002', 30, 120], ['4003', 1, 60]]],
    ]
    const customers = people.map(([name, email], i) => ({ Id: String(i + 1), DisplayName: name, PrimaryEmailAddr: { Address: email } }))
    const invoices = people.flatMap(([name], i) =>
      people[i][2].map(([number, late, amount]) => ({
        Id: number,
        DocNumber: number,
        TxnDate: dueDaysAgo(late + 30),
        DueDate: dueDaysAgo(late),
        TotalAmt: amount,
        Balance: amount,
        MetaData: { CreateTime: `${dueDaysAgo(late + 30)}T09:00:00-05:00`, LastUpdatedTime: `${dueDaysAgo(late + 30)}T09:00:00-05:00` },
        CurrencyRef: { value: 'USD', name: 'United States Dollar' },
        CustomerRef: { value: String(i + 1), name },
        Line: [{ Id: '1', LineNum: 1, DetailType: 'SalesItemLineDetail', Amount: amount, Description: 'Services', SalesItemLineDetail: { ItemRef: { value: '1', name: 'Services' }, Qty: 1 } }],
      }))
    )
    const contacts = people.map(([name, email], i) => ({ id: String(700 + i), properties: { email, firstname: name.split(' ')[0], lastname: 'Contact', company: name } }))
    await start({ accounts: [{ ...hub, data: { contacts, notes: [] } }, { ...qb, data: { customers, invoices } }] })

    const { status, body } = await get('/api/collections')
    assert.equal(status, 200)
    assert.deepEqual(body.customers.map((c) => c.name).sort(), people.map(([name]) => name).sort())
    checkFinalEmails(body, 'Barnett & Co Accounting')
    const final = (name) => {
      const c = byName(body, name)
      return reminderEmail({ customer: { name: c.name }, invoices: c.invoices, sender: 'Barnett & Co Accounting', tone: 'final' }).body
    }
    assert.match(final('Barnett Design'), /is now 1 day overdue and still unpaid:/)
    assert.match(final('Kim & Ortega Law'), /is now 14 days overdue and still unpaid:/)
    assert.match(final('Greenleaf Cafe'), /The oldest is now 45 days overdue:/)
    assert.match(final('Halvorsen Freight'), /The oldest is now 75 days overdue:/)
  })
})

describe('collections', () => {
  test('joins QuickBooks invoices to HubSpot contacts through the Proxy API', async () => {
    const { status, body } = await get('/api/collections')
    assert.equal(status, 200)
    const brightside = byName(body, 'Brightside Family Dentistry')
    assert.equal(brightside.contact.name, 'Maya Patel')
    assert.equal(brightside.owed, 2194.75)
    assert.deepEqual(brightside.invoices.map((i) => [i.number, i.daysOverdue]), [['1015', 72], ['1031', 18]])
    // What each invoice was for, from its QuickBooks lines.
    assert.deepEqual(brightside.invoices.map((i) => i.summary), ['Zirconia crown (1 unit) and Impression trays', 'Clear aligner case and Retainers (2)'])
    assert.equal(byName(body, 'Pinecrest Implant Center').invoices[0].summary, 'Full-arch implant bridge')
    // QuickBooks has this customer's email in capitals.
    assert.equal(byName(body, 'Cedar Grove Orthodontics').contact.name, 'Lucas Moreau')
    assert.equal(byName(body, 'Riverside Dental Care').contact, null)
    assert.equal(byName(body, 'Maple Street Dentistry'), undefined)
    assert.deepEqual(body.leftOut, [{ email: 'accounts@harborsmiles.example', customers: ['Harbor Smiles Downtown', 'Harbor Smiles Eastside'] }])
    assert.equal(byName(body, 'Harbor Smiles Downtown'), undefined)
    assert.equal(body.chaseFirst.length, 5)
    assert.equal(byName(body, 'Summit Smiles Dental Group').id, body.chaseFirst[0])

    const contacts = callsTo('GET', '/proxy/contacts')[0].query
    assert.equal(contacts.integrated_account_id, HUBSPOT_ACCOUNT_ID)
    assert.equal(contacts.associations, 'notes')
    assert.match(contacts.properties, /email/)
    assert.equal(callsTo('GET', '/proxy/invoices')[0].query.integrated_account_id, QUICKBOOKS_ACCOUNT_ID)
  })

  test('reads the last reminder from the contact\'s notes', async () => {
    const { body } = await get('/api/collections')
    const summit = byName(body, 'Summit Smiles Dental Group')
    assert.equal(summit.reminders.length, 2)
    assert.match(summit.reminders[0].text, /^Payment reminder sent on 29 Nov 2026 for invoice #1009/)
    assert.equal(summit.lastReminder, '2026-11-29T15:30:00.000Z')
    assert.equal(byName(body, 'Brightside Family Dentistry').lastReminder, null)
  })

  test('reads each contact\'s own newest notes, so the newest reminder shows in a portal with many notes', async () => {
    // 1,500 older notes on other records, and more notes on Maya Patel than are read per contact.
    const data = hubspot().data
    const maya = data.contacts.find((c) => c.properties.firstname === 'Maya')
    for (let i = 0; i < 1500; i++) data.notes.push({ id: String(100 + i), properties: { hs_note_body: 'Old note', hs_timestamp: '2025-01-01T00:00:00Z' } })
    for (let i = 0; i < NOTES_PER_CONTACT + 3; i++) {
      data.notes.push({ id: String(20000 + i), properties: { hs_note_body: `Call ${i}`, hs_timestamp: '2026-12-01T00:00:00Z' }, associations: { contacts: { results: [{ id: maya.id }] } } })
    }
    data.notes.push({ id: '30000', properties: { hs_note_body: 'Payment reminder sent on 10 Dec 2026 for invoice #1015 (954.75)', hs_timestamp: '2026-12-10T09:00:00Z' }, associations: { contacts: { results: [{ id: maya.id }] } } })
    const { body } = await get('/api/collections')
    assert.equal(byName(body, 'Brightside Family Dentistry').lastReminder, '2026-12-10T09:00:00Z')
    // It never lists every note in the portal.
    assert.equal(callsTo('GET', '/proxy/notes').length, 0)
    assert.ok(callsTo('GET', '/proxy/notes/30000').length === 1)
  })

  test('says which lists stopped at the record cap, so the screens can say totals may be missing some', async () => {
    assert.deepEqual((await get('/api/collections')).body.capped, [])
    const quickbooks = fake.state.accounts.find((a) => a.id === QUICKBOOKS_ACCOUNT_ID)
    for (let i = 0; i < 1200; i++) quickbooks.data.invoices.push({ Id: String(50000 + i), DocNumber: `P${i}`, Balance: 0, TotalAmt: 10, DueDate: '2025-01-01', CustomerRef: { value: '1' } })
    const { body } = await get('/api/collections')
    assert.deepEqual(body.capped, ['QuickBooks invoices'])
    assert.equal(body.maxRecords, 1000)
  })

  test('follows next_cursor with the same query until it is null', async () => {
    await start({ pageSize: 5 })
    const { body } = await get('/api/collections')
    assert.equal(body.summary.customers, 11)
    const pages = callsTo('GET', '/proxy/customers')
    assert.equal(pages.length, 3)
    assert.equal(pages[1].query.next_cursor, '5')
    assert.equal(pages[2].query.integrated_account_id, QUICKBOOKS_ACCOUNT_ID)
    assert.equal(callsTo('GET', '/proxy/contacts')[1].query.associations, 'notes')
  })

  test('waits for Retry-After on a 429, then tries again', async () => {
    await start({ rateLimitOnce: ['/proxy/invoices'] })
    const { status } = await get('/api/collections')
    assert.equal(status, 200)
    assert.deepEqual(sleeps, [1000])
    assert.equal(callsTo('GET', '/proxy/invoices').length, 2)
  })

  test('says which app to connect when one is missing', async () => {
    await start({ accounts: northwindSeed({ today: TODAY }).slice(0, 1) })
    const { status, body } = await get('/api/collections')
    assert.equal(status, 409)
    assert.equal(body.code, 'not_connected')
    assert.match(body.error, /Connect QuickBooks Online/)
  })

  test('asks to reconnect an account Truto marks needs_reauth', async () => {
    await start({ accounts: northwindSeed({ today: TODAY }).map((a, i) => (i === 1 ? { ...a, status: 'needs_reauth' } : a)) })
    const { status, body } = await get('/api/collections')
    assert.equal(status, 409)
    assert.equal(body.code, 'needs_reconnect')
  })

  test('shows Truto\'s message when a resource is not defined for the account', async () => {
    await start({ accounts: northwindSeed({ today: TODAY }).map((a, i) => (i === 1 ? { ...a, proxy: a.proxy.filter((r) => r.resource !== 'invoices') } : a)) })
    const { status, body } = await get('/api/collections')
    assert.equal(status, 502)
    assert.match(body.error, /Truto answered 400 to GET \/proxy\/invoices: Method list is not defined/)
  })
})

describe('mark as reminded', () => {
  async function brightside() {
    return byName((await get('/api/collections')).body, 'Brightside Family Dentistry')
  }

  test('writes one note on the HubSpot contact, and the table reads it back', async () => {
    const customer = await brightside()
    const { status, body } = await post(`/api/customers/${customer.id}/reminders`)
    assert.equal(status, 200)
    assert.equal(body.note.text, 'Payment reminder sent on 11 Dec 2026 for invoices #1015 (954.75), #1031 (1240.00)')

    const [call] = callsTo('POST', '/proxy/notes')
    assert.equal(call.query.integrated_account_id, HUBSPOT_ACCOUNT_ID)
    assert.equal(call.body.properties.hs_timestamp, new Date(NOW).toISOString())
    assert.deepEqual(call.body.associations, [{ to: { id: customer.contact.id }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 202 }] }])
    assert.match(call.headers['idempotency-key'], /^chasewell-reminder-[0-9a-f]{40}$/)

    const again = await brightside()
    assert.equal(again.lastReminder, new Date(NOW).toISOString())
    assert.match(again.reminders[0].text, /^Payment reminder sent on 11 Dec 2026/)
  })

  test('a second click on the same reminder the same day writes no second note', async () => {
    const customer = await brightside()
    const first = await post(`/api/customers/${customer.id}/reminders`)
    const second = await post(`/api/customers/${customer.id}/reminders`)
    assert.equal(second.status, 200)
    assert.equal(second.body.note.id, first.body.note.id)
    const [a, b] = callsTo('POST', '/proxy/notes')
    assert.equal(a.headers['idempotency-key'], b.headers['idempotency-key'])
    const maya = hubspot().data.contacts.find((c) => c.properties.firstname === 'Maya')
    const notes = hubspot().data.notes.filter((n) => n.associations?.contacts?.results?.some((r) => r.id === maya.id) && n.properties.hs_note_body.startsWith('Payment'))
    assert.equal(notes.length, 1)
    assert.equal((await brightside()).reminders.length, 1)
  })

  test('the note and its key are the same whatever tone the browser showed', async () => {
    const customer = await brightside()
    await post(`/api/customers/${customer.id}/reminders`, { tone: 'friendly' })
    await post(`/api/customers/${customer.id}/reminders`, { tone: 'final' })
    const [a, b] = callsTo('POST', '/proxy/notes')
    assert.equal(a.headers['idempotency-key'], b.headers['idempotency-key'])
    assert.equal(a.body.properties.hs_note_body, b.body.properties.hs_note_body)
    assert.doesNotMatch(a.body.properties.hs_note_body, /friendly|final|crown/i)
  })

  test('shows HubSpot\'s message and says to reconnect when the scope is missing', async () => {
    hubspot().scopes = ['crm.objects.contacts.read']
    const customer = await brightside()
    const { status, body } = await post(`/api/customers/${customer.id}/reminders`)
    assert.equal(status, 502)
    assert.equal(body.code, 'missing_scope')
    assert.match(body.error, /^Couldn't write the note to HubSpot\. Truto answered 403 to POST \/proxy\/notes: This app hasn't been granted all required scopes/)
    assert.match(body.error, /Reconnect HubSpot/)
    assert.equal((await brightside()).lastReminder, null)
  })

  // Brightside's reminder notes in the stand-in's HubSpot.
  const reminderNotes = (customer) =>
    hubspot().data.notes.filter((n) => n.associations?.contacts?.results?.some((r) => r.id === customer.contact.id) && n.properties.hs_note_body.startsWith('Payment'))

  test('after a refusal for a missing scope, a reconnect and a second click write one note', async () => {
    hubspot().scopes = ['crm.objects.contacts.read']
    const customer = await brightside()
    assert.equal((await post(`/api/customers/${customer.id}/reminders`)).body.code, 'missing_scope')
    // The user reconnects HubSpot and approves the write access.
    hubspot().scopes = ['crm.objects.contacts.read', 'crm.objects.contacts.write']
    const retry = await post(`/api/customers/${customer.id}/reminders`)
    assert.equal(retry.status, 200)
    const again = await post(`/api/customers/${customer.id}/reminders`)
    assert.equal(again.body.note.id, retry.body.note.id)
    const keys = callsTo('POST', '/proxy/notes').map((c) => c.headers['idempotency-key'])
    assert.notEqual(keys[1], keys[0])
    assert.equal(keys[2], keys[1])
    assert.equal(reminderNotes(customer).length, 1)
  })

  test('a 429 on the note write is retried with a new key, and a second click writes no second note', async () => {
    await start({ rateLimitOnce: ['/proxy/notes'] })
    const customer = await brightside()
    const first = await post(`/api/customers/${customer.id}/reminders`)
    assert.equal(first.status, 200)
    assert.deepEqual(sleeps, [1000])
    const second = await post(`/api/customers/${customer.id}/reminders`)
    assert.equal(second.body.note.id, first.body.note.id)
    assert.equal(reminderNotes(customer).length, 1)
  })

  test('the stand-in keeps every answer under its key, errors included, as Truto does', async () => {
    await start({ rateLimitOnce: ['/proxy/notes'] })
    const send = () =>
      fetch(`${fake.url}/proxy/notes?integrated_account_id=${HUBSPOT_ACCOUNT_ID}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${VALID_TOKEN}`, 'Idempotency-Key': 'same' },
        body: JSON.stringify({ properties: { hs_timestamp: 'now' } }),
      })
    assert.equal((await send()).status, 429)
    assert.equal((await send()).status, 429)
  })

  test('refuses a customer with no HubSpot contact, and an unknown customer, without writing', async () => {
    const collections = (await get('/api/collections')).body
    const riverside = byName(collections, 'Riverside Dental Care')
    assert.equal((await post(`/api/customers/${riverside.id}/reminders`)).body.code, 'no_contact')
    assert.equal((await post('/api/customers/does-not-exist/reminders')).status, 404)
    assert.equal(callsTo('POST', '/proxy/notes').length, 0)
  })

  test('the stand-in refuses a note without hs_timestamp or with a contact that does not exist, as HubSpot does', async () => {
    const send = (body) =>
      fetch(`${fake.url}/proxy/notes?integrated_account_id=${HUBSPOT_ACCOUNT_ID}`, { method: 'POST', headers: { Authorization: `Bearer ${VALID_TOKEN}` }, body: JSON.stringify(body) })
    assert.equal((await send({ properties: { hs_note_body: 'x' }, associations: [] })).status, 400)
    const res = await send({ properties: { hs_timestamp: 'now' }, associations: [{ to: { id: '404' }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 202 }] }] })
    assert.equal(res.status, 400)
    assert.match((await res.json()).message, /No contact with ID 404/)
  })
})

describe('AI agent', () => {
  test('creates one read-only server per active account, expiring in 7 days', async () => {
    const { status, body } = await post('/api/mcp')
    assert.equal(status, 200)
    assert.equal(body.servers.length, 2)
    for (const call of callsTo('POST', `/integrated-account/${HUBSPOT_ACCOUNT_ID}/mcp`)) {
      assert.deepEqual(call.body.config, { methods: ['read'] })
      assert.equal(call.body.name, MCP_SERVER_NAME)
      assert.equal(call.body.expires_at, new Date(NOW + 7 * 86_400_000).toISOString())
    }
    assert.match(body.snippets.claudeCode, /claude mcp add --transport http chasewell-hubspot http:\/\/127\.0\.0\.1:\d+\/mcp\/trtmcp_/)
    assert.deepEqual(Object.keys(JSON.parse(body.snippets.cursor).mcpServers), ['chasewell-hubspot', 'chasewell-quickbooks'])
  })

  test('creating again replaces its own servers instead of adding more', async () => {
    await post('/api/mcp')
    await post('/api/mcp')
    await post('/api/mcp')
    assert.equal(fake.state.servers.length, 2)
  })

  test('leaves servers it did not make alone, and deletes its own', async () => {
    fake.state.servers.push({ id: 'mine', name: 'my-own', integrated_account_id: HUBSPOT_ACCOUNT_ID, token: 't' })
    await post('/api/mcp')
    const res = await app.request('/api/mcp', { method: 'DELETE', headers: LOCAL }).then(json)
    assert.equal(res.body.deleted, 2)
    assert.deepEqual(fake.state.servers.map((s) => s.id), ['mine'])
  })

  test('says to connect an app first when none is active', async () => {
    await start({ accounts: [] })
    const { status, body } = await post('/api/mcp')
    assert.equal(status, 409)
    assert.match(body.error, /Connect an app first/)
  })
})

describe('webhooks', () => {
  const account = { id: '3da3', tenant_id: 'northwind-dental', integration: { name: 'hubspot', label: 'HubSpot' } }
  const event = (id, name, payload = account) => ({ id, event: name, payload, environment_id: 'e', created_at: 'now', webhook_id: 'w' })
  const signed = (evt, secret = SECRET) => {
    const body = JSON.stringify(evt)
    const v = createHmac('sha256', secret).update(body).digest('base64url')
    return app.request('/webhooks/truto', { method: 'POST', body, headers: { 'X-Truto-Signature': `format=sha256,v=${v}` } }).then(json)
  }
  const stored = async () => JSON.parse(await readFile(dataFile, 'utf8'))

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
    assert.equal((await app.request('/webhooks/truto', { method: 'POST', body: '{}' })).status, 401)
    assert.equal((await signed(event('e0', 'integrated_account:active'), 'other-secret')).status, 401)
  })

  test('active, authentication_error and reactivated set the account\'s status', async () => {
    assert.equal((await signed(event('e1', 'integrated_account:active'))).body.result, 'active')
    assert.equal((await stored()).accounts['3da3'].status, 'active')
    assert.equal((await signed(event('e2', 'integrated_account:authentication_error'))).body.result, 'reconnect')
    assert.equal((await stored()).accounts['3da3'].status, 'reconnect')
    assert.equal((await signed(event('e3', 'integrated_account:reactivated'))).body.result, 'active')
    assert.equal((await stored()).accounts['3da3'].status, 'active')
  })

  test('drops a repeated delivery of the same event id', async () => {
    await signed(event('e1', 'integrated_account:active'))
    assert.equal((await signed(event('e1', 'integrated_account:authentication_error'))).body.result, 'duplicate')
    assert.equal((await stored()).accounts['3da3'].status, 'active')
  })

  test('ignores another tenant\'s accounts', async () => {
    assert.equal((await signed(event('e4', 'integrated_account:active', { ...account, tenant_id: 'someone-else' }))).body.result, 'ignored')
  })

  test('keeps its record readable only by its owner', async () => {
    await signed(event('e5', 'integrated_account:active'))
    assert.equal((await stat(dataFile)).mode & 0o777, 0o600)
  })
})

describe('the API token stays on the server', () => {
  test('no /api answer holds it', async () => {
    for (const path of ['/api/accounts', '/api/collections']) assert.ok(!JSON.stringify((await get(path)).body).includes(VALID_TOKEN))
    assert.ok(!JSON.stringify((await post('/api/link-token')).body).includes(VALID_TOKEN))
  })
})
