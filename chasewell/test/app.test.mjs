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

async function start({ token, callTimeoutMs, ...options } = {}) {
  if (fake) await fake.close()
  fake = await startFakeTruto({ today: TODAY, now: () => NOW, ...options })
  sleeps = []
  dataFile = join(dir, `accounts-${Math.random()}.json`)
  app = createApp({
    config: { token: token || VALID_TOKEN, apiUrl: fake.url, tenantId: 'northwind-dental', businessName: 'Northwind Dental', webhookSecret: SECRET, dataFile },
    now: () => NOW,
    sleep: async (ms) => sleeps.push(ms),
    log: () => {},
    callTimeoutMs,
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
// A HubSpot account of another tenant, in the same Truto environment.
const otherTenantsAccount = () => ({ ...northwindSeed({ today: TODAY })[0], id: 'someone-elses', tenant_id: 'other' })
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

  test('a wrong API token answers 502 in plain words, with Truto\'s 401 message in the details', async () => {
    await start({ token: 'wrong' })
    const { status, body } = await get('/api/accounts')
    assert.equal(status, 502)
    assert.equal(body.code, 'truto_token')
    assert.match(body.error, /^Truto didn't accept Chasewell's API token\. Check TRUTO_API_TOKEN/)
    assert.match(body.details, /Truto answered 401/)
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

describe('disconnect', () => {
  const del = (path) => app.request(path, { method: 'DELETE', headers: LOCAL }).then(json)
  const stored = async () => JSON.parse(await readFile(dataFile, 'utf8')).accounts

  test('deletes the account through Truto, forgets it, and the app shows Connect again', async () => {
    await get('/api/accounts')
    assert.ok((await stored())[HUBSPOT_ACCOUNT_ID])
    const { status, body } = await del(`/api/accounts/${HUBSPOT_ACCOUNT_ID}`)
    assert.equal(status, 200)
    assert.deepEqual(body, { disconnected: HUBSPOT_ACCOUNT_ID })
    assert.equal(callsTo('DELETE', `/integrated-account/${HUBSPOT_ACCOUNT_ID}`).length, 1)
    assert.equal(hubspot(), undefined)
    assert.equal((await stored())[HUBSPOT_ACCOUNT_ID], undefined)
    const after = await get('/api/accounts')
    assert.deepEqual(after.body.apps.map((a) => a.account?.id ?? null), [null, QUICKBOOKS_ACCOUNT_ID])
  })

  test('refuses another tenant\'s account without asking Truto, which would delete it', async () => {
    fake.state.accounts.push(otherTenantsAccount())
    const { status, body } = await del('/api/accounts/someone-elses')
    assert.equal(status, 404)
    assert.equal(body.code, 'not_found')
    assert.equal(body.error, 'That account is not one of this workspace\'s connections.')
    assert.equal(fake.state.calls.filter((c) => c.method === 'DELETE').length, 0)
    assert.ok(fake.state.accounts.some((a) => a.id === 'someone-elses'))
  })

  test('refuses an id that is no account, without asking Truto', async () => {
    const { status, body } = await del('/api/accounts/no-such-account')
    assert.equal(status, 404)
    assert.equal(body.code, 'not_found')
    assert.equal(fake.state.calls.filter((c) => c.method === 'DELETE').length, 0)
  })

  test('an account Truto no longer has (deleted elsewhere meanwhile) counts as disconnected', async () => {
    await start({ faults: [{ path: `/integrated-account/${HUBSPOT_ACCOUNT_ID}`, method: 'DELETE', status: 404, body: { statusCode: 404, error: 'Not Found', message: 'Integrated account not found' } }] })
    await get('/api/accounts')
    const { status, body } = await del(`/api/accounts/${HUBSPOT_ACCOUNT_ID}`)
    assert.equal(status, 200)
    assert.deepEqual(body, { disconnected: HUBSPOT_ACCOUNT_ID })
    assert.equal((await stored())[HUBSPOT_ACCOUNT_ID], undefined)
  })

  test('a Truto error says so in plain words, with Truto\'s words in the details, and keeps the account', async () => {
    const generic = { statusCode: 500, error: 'Internal Server Error', message: 'Internal server error' }
    await start({ faults: [{ path: `/integrated-account/${HUBSPOT_ACCOUNT_ID}`, method: 'DELETE', status: 500, body: generic, times: Infinity }] })
    await get('/api/accounts')
    const { status, body } = await del(`/api/accounts/${HUBSPOT_ACCOUNT_ID}`)
    assert.equal(status, 502)
    assert.equal(body.code, 'truto_down')
    assert.equal(body.error, "Truto isn't answering right now. Your data is safe. Try again in a minute.")
    assert.equal(body.details, `Truto answered 500 to DELETE /integrated-account/${HUBSPOT_ACCOUNT_ID}: Internal server error`)
    // A DELETE is never sent twice.
    assert.equal(callsTo('DELETE', `/integrated-account/${HUBSPOT_ACCOUNT_ID}`).length, 1)
    assert.ok(hubspot())
    assert.ok((await stored())[HUBSPOT_ACCOUNT_ID])
  })

  test('the collections are read again, and from the new account once one is connected', async () => {
    assert.equal((await get('/api/collections')).status, 200)
    await del(`/api/accounts/${HUBSPOT_ACCOUNT_ID}`)
    const gone = await get('/api/collections')
    assert.equal(gone.status, 409)
    assert.equal(gone.body.code, 'not_connected')
    assert.match(gone.body.error, /^Connect HubSpot/)

    // A different HubSpot account, connected through Truto's Connect UI.
    const NEW_ID = '3da3f403-93a5-49e7-b04b-0a0a79f5e9a7'
    const seed = northwindSeed({ today: TODAY })[0]
    fake.state.accounts.push({ ...seed, id: NEW_ID })
    fake.state.calls.length = 0
    const back = await get('/api/collections')
    assert.equal(back.status, 200)
    const contactReads = callsTo('GET', '/proxy/contacts')
    assert.ok(contactReads.length > 0)
    assert.ok(contactReads.every((c) => c.query.integrated_account_id === NEW_ID))
  })

  test('the demo\'s Connect route answers 404 outside the demo', async () => {
    const { status } = await post('/api/demo/connect', { integration: 'hubspot' })
    assert.equal(status, 404)
  })

  test('in the demo, Connect puts the sample account back after a disconnect', async () => {
    const demo = createApp({
      config: {
        token: VALID_TOKEN,
        apiUrl: fake.url,
        tenantId: 'northwind-dental',
        businessName: 'Northwind Dental',
        webhookSecret: SECRET,
        dataFile,
        demo: true,
        restoreDemoAccount: (integration) => fake.restore(integration),
      },
      now: () => NOW,
      log: () => {},
    })
    const ask = (method, path, body) =>
      demo.request(path, { method, headers: { ...LOCAL, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then(json)
    assert.equal((await ask('DELETE', `/api/accounts/${HUBSPOT_ACCOUNT_ID}`)).status, 200)
    assert.equal(hubspot(), undefined)
    assert.equal((await ask('POST', '/api/demo/connect', { integration: 'nope' })).status, 400)
    const { status, body } = await ask('POST', '/api/demo/connect', { integration: 'hubspot' })
    assert.equal(status, 200)
    assert.deepEqual(body, { connected: 'hubspot' })
    const accounts = await ask('GET', '/api/accounts')
    assert.deepEqual(accounts.body.apps.map((a) => a.account?.status), ['active', 'active'])
    assert.equal((await ask('GET', '/api/collections')).status, 200)
  })
})

describe('the stand-in for Truto\'s DELETE /integrated-account/:id', () => {
  const trutoDelete = (id) =>
    fetch(`${fake.url}/integrated-account/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${VALID_TOKEN}` } }).then(json)

  test('answers 200 { id } and deletes the account\'s MCP servers with it', async () => {
    await post('/api/mcp')
    assert.ok(fake.state.servers.some((s) => s.integrated_account_id === HUBSPOT_ACCOUNT_ID))
    const { status, body } = await trutoDelete(HUBSPOT_ACCOUNT_ID)
    assert.equal(status, 200)
    assert.deepEqual(body, { id: HUBSPOT_ACCOUNT_ID })
    assert.equal(fake.state.servers.some((s) => s.integrated_account_id === HUBSPOT_ACCOUNT_ID), false)
    assert.ok(fake.state.servers.some((s) => s.integrated_account_id === QUICKBOOKS_ACCOUNT_ID))
  })

  test('refuses an unknown id with Truto\'s 404', async () => {
    const { status, body } = await trutoDelete('no-such-account')
    assert.equal(status, 404)
    assert.deepEqual(body, { statusCode: 404, error: 'Not Found', message: 'Integrated account not found' })
  })

  test('refuses another environment\'s account with the same 404, and keeps it', async () => {
    fake.state.accounts.push({ ...northwindSeed({ today: TODAY })[0], id: 'other-env', environment_id: 'another-environment' })
    const { status, body } = await trutoDelete('other-env')
    assert.equal(status, 404)
    assert.equal(body.message, 'Integrated account not found')
    assert.ok(fake.state.accounts.some((a) => a.id === 'other-env'))
  })

  test('deletes another tenant\'s account in its environment, as Truto does: the API token has no tenant limit', async () => {
    fake.state.accounts.push(otherTenantsAccount())
    const { status } = await trutoDelete('someone-elses')
    assert.equal(status, 200)
    assert.equal(fake.state.accounts.some((a) => a.id === 'someone-elses'), false)
  })

  test('refuses a call without the API token', async () => {
    const res = await fetch(`${fake.url}/integrated-account/${HUBSPOT_ACCOUNT_ID}`, { method: 'DELETE' })
    assert.equal(res.status, 401)
    assert.ok(hubspot())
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

  test('says how many invoices it read, so no invoices is told apart from all paid', async () => {
    const { body } = await get('/api/collections')
    assert.ok(body.invoicesRead > body.customers.length)
    for (const a of fake.state.accounts) if (a.data.invoices) a.data.invoices = []
    const empty = await get('/api/collections?fresh=1')
    assert.equal(empty.status, 200)
    assert.equal(empty.body.invoicesRead, 0)
    assert.deepEqual(empty.body.customers, [])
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
    // It never lists every note in the portal, and reads the newest ones in one batch read.
    assert.equal(callsTo('GET', '/proxy/notes').length, 0)
    const batches = callsTo('POST', '/proxy/notes-batch-read')
    assert.equal(batches.length, 1)
    assert.ok(batches[0].body.inputs.some((input) => input.id === '30000'))
    assert.equal(batches[0].query.integrated_account_id, HUBSPOT_ACCOUNT_ID)
    assert.equal(fake.state.calls.filter((c) => c.method === 'GET' && c.path.startsWith('/proxy/notes/')).length, 0)
  })

  test('says which lists stopped at the record cap, so the screens can say totals may be missing some', async () => {
    assert.deepEqual((await get('/api/collections')).body.capped, [])
    const quickbooks = fake.state.accounts.find((a) => a.id === QUICKBOOKS_ACCOUNT_ID)
    for (let i = 0; i < 1200; i++) quickbooks.data.invoices.push({ Id: String(50000 + i), DocNumber: `P${i}`, Balance: 0, TotalAmt: 10, DueDate: '2025-01-01', CustomerRef: { value: '1' } })
    const { body } = await get('/api/collections?fresh=1')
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

  test('keeps Truto\'s message in the details when a resource is not defined for the account', async () => {
    await start({ accounts: northwindSeed({ today: TODAY }).map((a, i) => (i === 1 ? { ...a, proxy: a.proxy.filter((r) => r.resource !== 'invoices') } : a)) })
    const { status, body } = await get('/api/collections')
    assert.equal(status, 502)
    assert.equal(body.code, 'truto_error')
    assert.match(body.error, /^Truto refused this request\./)
    assert.match(body.details, /Truto answered 400 to GET \/proxy\/invoices: Method list is not defined/)
  })
})

describe('when an app or Truto fails', () => {
  // The id of one of Summit Smiles' reminder notes in the seed.
  const summitNoteIds = () => {
    const data = hubspot().data
    const contact = data.contacts.find((c) => c.properties.email === 'billing@summitsmiles.example') || data.contacts.find((c) => /summit/i.test(c.properties.company || ''))
    return data.notes.filter((n) => n.associations?.contacts?.results?.some((r) => r.id === contact.id)).map((n) => n.id)
  }

  test('one note HubSpot cannot read leaves it out, shows the page, and counts the customer', async () => {
    // Summit Smiles' newest reminder note.
    const failing = hubspot().data.notes.find((n) => summitNoteIds().includes(n.id) && n.properties.hs_note_body.startsWith('Payment') && n.properties.hs_timestamp.startsWith('2026-11-29')).id
    await start({ failNotes: [failing] })
    const { status, body } = await get('/api/collections')
    assert.equal(status, 200)
    assert.equal(body.remindersMissing, 1)
    const summit = byName(body, 'Summit Smiles Dental Group')
    assert.equal(summit.reminders.length, 1)
    assert.equal(summit.lastReminder, '2026-11-01T15:30:00.000Z')
    assert.equal(byName(body, 'Pinecrest Implant Center').reminders.length, 1)
    // The page marks that customer, so it says "unavailable", not "Never", and stays out of bulk reminders.
    assert.equal(summit.historyUnavailable, true)
    assert.equal(byName(body, 'Pinecrest Implant Center').historyUnavailable, false)
  })

  test('every note read well counts no customer as missing', async () => {
    const { body } = await get('/api/collections')
    assert.equal(body.remindersMissing, 0)
    assert.ok(body.customers.every((c) => c.historyUnavailable === false))
  })

  test('a failed batch read of notes shows the page and counts each owing customer with a contact', async () => {
    await start({ faults: [{ path: '/proxy/notes-batch-read', status: 503, remote: true, times: Infinity }] })
    const { status, body } = await get('/api/collections')
    assert.equal(status, 200)
    assert.ok(body.remindersMissing > 0)
    assert.equal(byName(body, 'Summit Smiles Dental Group').reminders.length, 0)
    assert.equal(byName(body, 'Summit Smiles Dental Group').historyUnavailable, true)
    assert.equal(byName(body, 'Summit Smiles Dental Group').lastReminder, null)
    // A read sent as POST is tried again after an outage: 3 tries. A 500 is not.
    assert.equal(callsTo('POST', '/proxy/notes-batch-read').length, 3)
    await start({ faults: [{ path: '/proxy/notes-batch-read', status: 500, remote: true, times: Infinity }] })
    assert.equal((await get('/api/collections')).status, 200)
    assert.equal(callsTo('POST', '/proxy/notes-batch-read').length, 1)
  })

  test('a batch read Truto does not define for the account falls back to reading each note', async () => {
    await start({ faults: [{ path: '/proxy/notes-batch-read', status: 404, times: Infinity }] })
    const { status, body } = await get('/api/collections')
    assert.equal(status, 200)
    assert.equal(body.remindersMissing, 0)
    assert.equal(byName(body, 'Summit Smiles Dental Group').reminders.length, 2)
    assert.ok(fake.state.calls.some((c) => c.method === 'GET' && c.path.startsWith('/proxy/notes/')))
  })

  test('a batch read in an unexpected shape counts its customers as missing, never as "no reminders"', async () => {
    await start({ faults: [{ path: '/proxy/notes-batch-read', status: 200, body: { data: 'surprise' }, times: Infinity }] })
    const { status, body } = await get('/api/collections')
    assert.equal(status, 200)
    assert.ok(body.remindersMissing > 0)
    assert.equal(byName(body, 'Summit Smiles Dental Group').lastReminder, null)
  })

  test('a batch read answered as a bare list is read too', async () => {
    // The stand-in's own results for Summit Smiles' notes, sent back without the `results` wrapper.
    const res = await fetch(`${fake.url}/proxy/notes-batch-read?integrated_account_id=${HUBSPOT_ACCOUNT_ID}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${VALID_TOKEN}` },
      body: JSON.stringify({ properties: ['hs_note_body', 'hs_timestamp'], inputs: summitNoteIds().map((id) => ({ id })) }),
    })
    const bare = (await res.json()).results
    assert.ok(bare.length > 0)
    await start({ faults: [{ path: '/proxy/notes-batch-read', status: 200, body: bare, times: Infinity }] })
    const { body } = await get('/api/collections')
    assert.equal(byName(body, 'Summit Smiles Dental Group').reminders.length, 2)
  })

  test('the stand-in refuses a batch read with no inputs, or more than 100, as HubSpot does', async () => {
    const send = (inputs) =>
      fetch(`${fake.url}/proxy/notes-batch-read?integrated_account_id=${HUBSPOT_ACCOUNT_ID}`, { method: 'POST', headers: { Authorization: `Bearer ${VALID_TOKEN}` }, body: JSON.stringify({ properties: [], inputs }) })
    assert.equal((await send([])).status, 400)
    const tooMany = await send(Array.from({ length: 101 }, (_, i) => ({ id: String(i) })))
    assert.equal(tooMany.status, 400)
    assert.match((await tooMany.json()).message, /exceeds the limit of 100/)
    // An id it cannot read goes in `errors`, with a 207.
    const partial = await send([{ id: summitNoteIds()[0] }, { id: '999999' }])
    assert.equal(partial.status, 207)
    const answer = await partial.json()
    assert.equal(answer.results.length, 1)
    assert.deepEqual(answer.errors[0].context.ids, ['999999'])
  })

  test('HubSpot contacts answering 503 once are read again, and the page loads', async () => {
    await start({ faults: [{ path: '/proxy/contacts', status: 503, remote: true }] })
    const { status } = await get('/api/collections')
    assert.equal(status, 200)
    assert.equal(callsTo('GET', '/proxy/contacts').length, 2)
    assert.deepEqual(sleeps, [250])
  })

  test('HubSpot contacts answering 503 each time fail the page in plain words, with the raw text in the details', async () => {
    await start({ faults: [{ path: '/proxy/contacts', status: 503, remote: true, times: Infinity }] })
    const { status, body } = await get('/api/collections')
    assert.equal(status, 502)
    assert.equal(body.code, 'app_down')
    assert.equal(body.error, "HubSpot isn't answering right now. That's on HubSpot's side, and your data is safe. Try again in a few minutes.")
    assert.match(body.details, /Truto answered 503 to GET \/proxy\/contacts/)
    assert.equal(callsTo('GET', '/proxy/contacts').length, 3)
  })

  test('QuickBooks invoices answering 502 each time name QuickBooks', async () => {
    await start({ faults: [{ path: '/proxy/invoices', status: 502, remote: true, times: Infinity }] })
    const { body } = await get('/api/collections')
    assert.match(body.error, /^QuickBooks Online isn't answering right now\. That's on QuickBooks Online's side/)
  })

  test('Truto\'s own generic 500 (the 14 Dec error) says Truto is not answering', async () => {
    const generic = { statusCode: 500, error: 'Internal Server Error', message: 'Internal server error', request_id: '00000000-0000-4000-8000-000000000000' }
    await start({ faults: [{ path: '/integrated-account', status: 500, body: generic, times: Infinity }] })
    const { status, body } = await get('/api/collections')
    assert.equal(status, 502)
    assert.equal(body.code, 'truto_down')
    assert.equal(body.error, "Truto isn't answering right now. Your data is safe. Try again in a minute.")
    assert.equal(body.details, 'Truto answered 500 to GET /integrated-account: Internal server error')
  })

  test('Truto closing the connection each time says Truto is not answering', async () => {
    await start({ faults: [{ path: '/proxy/customers', drop: true, times: Infinity }] })
    const { status, body } = await get('/api/collections')
    assert.equal(status, 502)
    assert.equal(body.code, 'truto_down')
    assert.match(body.details, /^Could not reach Truto for GET \/proxy\/customers/)
  })

  test('a read Truto never answers ends after the time limit in plain words, and is not sent again', async () => {
    await start({ callTimeoutMs: 200, faults: [{ path: '/proxy/customers', hang: true }] })
    const { status, body } = await get('/api/collections')
    assert.equal(status, 502)
    assert.equal(body.code, 'truto_down')
    assert.equal(body.details, 'Could not reach Truto for GET /proxy/customers: no answer within 0.2 s')
    assert.equal(callsTo('GET', '/proxy/customers').length, 1)
  })

  test('a plan limit says to check the plan, and is not tried again', async () => {
    await start({ faults: [{ path: '/proxy/invoices', status: 429, body: { statusCode: 429, message: 'Free plan limit reached', truto_error_code: 'free_plan_call_limit' }, times: Infinity }] })
    const { body } = await get('/api/collections')
    assert.equal(body.code, 'plan_limit')
    assert.equal(callsTo('GET', '/proxy/invoices').length, 1)
  })

  test('the collections are kept for a minute, and Refresh (fresh=1) reads them again', async () => {
    await get('/api/collections')
    await get('/api/collections')
    assert.equal(callsTo('GET', '/proxy/invoices').length, 1)
    // The account list is still read each time, so a reconnect is seen at once.
    assert.equal(callsTo('GET', '/integrated-account').length, 2)
    await get('/api/collections?fresh=1')
    assert.equal(callsTo('GET', '/proxy/invoices').length, 2)
  })

  test('the collections are read again after a minute, or after a webhook', async () => {
    let clock = NOW
    const timed = createApp({
      config: { token: VALID_TOKEN, apiUrl: fake.url, tenantId: 'northwind-dental', businessName: 'Northwind Dental', webhookSecret: SECRET, dataFile },
      now: () => clock,
      sleep: async () => {},
      log: () => {},
    })
    const read = () => timed.request('/api/collections', { headers: LOCAL })
    await read()
    clock += 59_000
    await read()
    assert.equal(callsTo('GET', '/proxy/invoices').length, 1)
    clock += 2_000
    await read()
    assert.equal(callsTo('GET', '/proxy/invoices').length, 2)

    const body = JSON.stringify({ id: 'w1', event: 'integrated_account:active', payload: { id: '3da3', tenant_id: 'northwind-dental' }, environment_id: 'e', created_at: 'now', webhook_id: 'w' })
    const v = createHmac('sha256', SECRET).update(body).digest('base64url')
    assert.equal((await timed.request('/webhooks/truto', { method: 'POST', body, headers: { 'X-Truto-Signature': `format=sha256,v=${v}` } })).status, 200)
    await read()
    assert.equal(callsTo('GET', '/proxy/invoices').length, 3)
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
    assert.equal(body.note.text, 'Payment reminder sent on 11 Dec 2026 for invoices #1015 (954.75 USD), #1031 (1240.00 USD)')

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
    assert.equal(callsTo('POST', '/proxy/notes').length, 1)
    const maya = hubspot().data.contacts.find((c) => c.properties.firstname === 'Maya')
    const notes = hubspot().data.notes.filter((n) => n.associations?.contacts?.results?.some((r) => r.id === maya.id) && n.properties.hs_note_body.startsWith('Payment'))
    assert.equal(notes.length, 1)
    assert.equal((await brightside()).reminders.length, 1)
  })

  test('the note and its key are the same whatever tone the browser showed', async () => {
    await post(`/api/customers/${(await brightside()).id}/reminders`, { tone: 'friendly' })
    const [a] = callsTo('POST', '/proxy/notes')
    await start()
    await post(`/api/customers/${(await brightside()).id}/reminders`, { tone: 'final' })
    const [b] = callsTo('POST', '/proxy/notes')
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
    assert.equal(body.error, "Couldn't write the note to HubSpot. HubSpot did not allow Chasewell to add notes. Reconnect HubSpot and approve all the access it asks for.")
    assert.match(body.details, /Truto answered 403 to POST \/proxy\/notes: This app hasn't been granted all required scopes/)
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
    assert.equal(keys.length, 2)
    assert.notEqual(keys[1], keys[0])
    assert.equal(reminderNotes(customer).length, 1)
  })

  test('a webhook that arrives while a second try reads the contact again still writes the note', async () => {
    const contactId = (await brightside()).contact.id
    // The second try's contact read meets a 429; while the app waits, a webhook
    // tells it an account changed.
    await start({ rateLimitOnce: [`/proxy/contacts/${contactId}`] })
    const body = JSON.stringify({ id: 'w1', event: 'integrated_account:active', payload: { id: '3da3', tenant_id: 'northwind-dental' }, environment_id: 'e', created_at: 'now', webhook_id: 'w' })
    const v = createHmac('sha256', SECRET).update(body).digest('base64url')
    let webhook
    app = createApp({
      config: { token: VALID_TOKEN, apiUrl: fake.url, tenantId: 'northwind-dental', businessName: 'Northwind Dental', webhookSecret: SECRET, dataFile },
      now: () => NOW,
      sleep: async () => {
        webhook = await app.request('/webhooks/truto', { method: 'POST', body, headers: { 'X-Truto-Signature': `format=sha256,v=${v}` } })
      },
      log: () => {},
    })
    hubspot().scopes = ['crm.objects.contacts.read']
    const customer = await brightside()
    assert.equal((await post(`/api/customers/${customer.id}/reminders`)).body.code, 'missing_scope')
    hubspot().scopes = ['crm.objects.contacts.read', 'crm.objects.contacts.write']
    const retry = await post(`/api/customers/${customer.id}/reminders`)
    assert.equal(webhook.status, 200)
    assert.equal(retry.status, 200)
    assert.equal(reminderNotes(customer).length, 1)
  })

  test('two clicks at once (two tabs, a double click) write one note and get the same answer', async () => {
    const customer = await brightside()
    const [a, b] = await Promise.all([post(`/api/customers/${customer.id}/reminders`), post(`/api/customers/${customer.id}/reminders`)])
    assert.equal(a.status, 200)
    assert.equal(b.status, 200)
    assert.equal(b.body.note.id, a.body.note.id)
    assert.equal(callsTo('POST', '/proxy/notes').length, 1)
    assert.equal(reminderNotes(customer).length, 1)
  })

  test('a customer HubSpot shows as reminded today gets that note back, and no second one', async () => {
    const customer = await brightside()
    hubspot().data.notes.push({
      id: '9500',
      properties: { hs_note_body: 'Payment reminder sent on 11 Dec 2026 for invoices #1015 (954.75)', hs_timestamp: new Date(NOW - 3_600_000).toISOString() },
      associations: { contacts: { results: [{ id: customer.contact.id, type: 'note_to_contact' }] } },
    })
    const fresh = byName((await get('/api/collections?fresh=1')).body, 'Brightside Family Dentistry')
    const { status, body } = await post(`/api/customers/${fresh.id}/reminders`)
    assert.equal(status, 200)
    assert.equal(body.note.id, '9500')
    assert.equal(callsTo('POST', '/proxy/notes').length, 0)
  })

  test('after an error the app wrote the note anyway, the next click finds it and writes no second one', async () => {
    await start({ faults: [{ path: '/proxy/notes', status: 503, remote: true, failAfterWrite: true }] })
    const customer = await brightside()
    const first = await post(`/api/customers/${customer.id}/reminders`)
    assert.equal(first.status, 502)
    assert.equal(first.body.code, 'app_down')
    assert.equal(reminderNotes(customer).length, 1)
    const second = await post(`/api/customers/${customer.id}/reminders`)
    assert.equal(second.status, 200)
    assert.equal(second.body.note.id, reminderNotes(customer)[0].id)
    assert.equal(callsTo('POST', '/proxy/notes').length, 1)
    assert.equal(reminderNotes(customer).length, 1)
  })

  test('a note write Truto never answers says it could not confirm, and keeps the same key for the next click', async () => {
    await start({ callTimeoutMs: 200, faults: [{ path: '/proxy/notes', hang: true }] })
    const customer = await brightside()
    const first = await post(`/api/customers/${customer.id}/reminders`)
    assert.equal(first.status, 502)
    assert.equal(first.body.code, 'unconfirmed')
    assert.match(first.body.error, /^Couldn't confirm the note reached HubSpot: Truto didn't answer in time\./)
    assert.equal(callsTo('POST', '/proxy/notes').length, 1)
    assert.equal((await post(`/api/customers/${customer.id}/reminders`)).status, 200)
    const keys = callsTo('POST', '/proxy/notes').map((c) => c.headers['idempotency-key'])
    assert.equal(keys[1], keys[0])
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

  test('a note write that meets a 503 or 504 is not sent again with a new key, and says so in plain words', async () => {
    for (const status of [503, 504]) {
      await start({ faults: [{ path: '/proxy/notes', status, remote: true }] })
      const customer = await brightside()
      const { status: answered, body } = await post(`/api/customers/${customer.id}/reminders`)
      assert.equal(answered, 502)
      assert.equal(body.code, 'app_down')
      assert.equal(body.error, "Couldn't write the note to HubSpot. HubSpot isn't answering right now. That's on HubSpot's side, and your data is safe. Try again in a few minutes.")
      assert.match(body.details, new RegExp(`Truto answered ${status} to POST /proxy/notes`))
      assert.deepEqual(sleeps, [])
      assert.equal(callsTo('POST', '/proxy/notes').length, 1)
      assert.equal(reminderNotes(customer).length, 0)
    }
  })

  test('a note write whose connection drops after Truto wrote it is not sent again, and the next click keeps one note', async () => {
    await start({ faults: [{ path: '/proxy/notes', dropAfterWrite: true }] })
    const customer = await brightside()
    const first = await post(`/api/customers/${customer.id}/reminders`)
    assert.equal(first.status, 502)
    assert.equal(first.body.code, 'unconfirmed')
    assert.match(first.body.error, /Couldn't confirm the note reached HubSpot/)
    assert.equal(callsTo('POST', '/proxy/notes').length, 1)
    assert.equal(reminderNotes(customer).length, 1)

    // Truto's handler ends and stores the answer; the next click sends the same key.
    fake.state.finishLate()
    const second = await post(`/api/customers/${customer.id}/reminders`)
    assert.equal(second.status, 200)
    const keys = callsTo('POST', '/proxy/notes').map((c) => c.headers['idempotency-key'])
    assert.equal(keys.length, 2)
    assert.equal(keys[1], keys[0])
    assert.equal(reminderNotes(customer).length, 1)
  })

  test('a note write whose connection drops before an answer is not sent again by itself', async () => {
    await start({ faults: [{ path: '/proxy/notes', drop: true }] })
    const customer = await brightside()
    const { status, body } = await post(`/api/customers/${customer.id}/reminders`)
    assert.equal(status, 502)
    assert.equal(body.code, 'unconfirmed')
    assert.equal(callsTo('POST', '/proxy/notes').length, 1)
    assert.equal(reminderNotes(customer).length, 0)
    // Nothing was stored under the key, so the next click writes the note.
    assert.equal((await post(`/api/customers/${customer.id}/reminders`)).status, 200)
    assert.equal(reminderNotes(customer).length, 1)
  })

  test('a note write that cannot reach Truto at all says Truto is not answering, and writes nothing', async () => {
    // Node's fetch fails this way when nothing listens: the request never left.
    let refused = 0
    app = createApp({
      config: { token: VALID_TOKEN, apiUrl: fake.url, tenantId: 'northwind-dental', businessName: 'Northwind Dental', webhookSecret: SECRET, dataFile },
      fetchImpl: async (url, init) => {
        if (init?.method === 'POST' && new URL(url).pathname === '/proxy/notes') {
          refused++
          throw new TypeError('fetch failed', { cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1'), { code: 'ECONNREFUSED' }) })
        }
        return fetch(url, init)
      },
      now: () => NOW,
      sleep: async (ms) => sleeps.push(ms),
      log: () => {},
    })
    const customer = await brightside()
    const { status, body } = await post(`/api/customers/${customer.id}/reminders`)
    assert.equal(status, 502)
    assert.equal(body.code, 'truto_down')
    assert.match(body.error, /Truto isn't answering right now/)
    assert.match(body.details, /ECONNREFUSED/)
    // Sent once more with the same key (it never left), then given up.
    assert.equal(refused, 2)
    assert.equal(reminderNotes(customer).length, 0)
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

  const qbMcp = `/integrated-account/${QUICKBOOKS_ACCOUNT_ID}/mcp`

  test('a create that fails halfway keeps the old servers and leaves no new one behind', async () => {
    const first = await post('/api/mcp')
    const before = fake.state.servers.map((s) => s.id)
    await start({ faults: [{ path: qbMcp, method: 'POST', status: 500 }] })
    fake.state.servers.push(...first.body.servers.map((s, i) => ({ id: before[i], name: MCP_SERVER_NAME, integrated_account_id: i ? QUICKBOOKS_ACCOUNT_ID : HUBSPOT_ACCOUNT_ID, token: `old-${i}` })))
    const { status } = await post('/api/mcp')
    assert.equal(status, 502)
    // The old servers still work; the new HubSpot one made before the failure is gone.
    assert.deepEqual(fake.state.servers.map((s) => s.id).sort(), [...before].sort())
  })

  test('an account full of its own old servers is cleared and the create tried again', async () => {
    await start({ mcpLimit: 1 })
    await post('/api/mcp')
    const { status, body } = await post('/api/mcp')
    assert.equal(status, 200)
    assert.equal(body.servers.length, 2)
    assert.equal(fake.state.servers.length, 2)
    assert.ok(body.servers.every((s) => fake.state.servers.some((f) => s.url.endsWith(f.token))))
  })

  test('an account full of servers Chasewell did not make says so plainly, without "try again"', async () => {
    await start({ mcpLimit: 1 })
    fake.state.servers.push({ id: 'theirs', name: 'my-own', integrated_account_id: QUICKBOOKS_ACCOUNT_ID, token: 't' })
    await get('/api/accounts')
    const { status, body } = await post('/api/mcp')
    assert.equal(status, 409)
    assert.equal(body.code, 'mcp_limit')
    assert.match(body.error, /^QuickBooks Online already has as many MCP servers as Truto allows/)
    assert.doesNotMatch(body.error, /try again/i)
    assert.match(body.details, /Maximum of 1 tokens allowed per integrated account/)
    // Nothing of ours left behind, theirs untouched.
    assert.deepEqual(fake.state.servers.map((s) => s.id), ['theirs'])
  })

  test('two creates at once make one set of servers, and both get the same addresses', async () => {
    const [a, b] = await Promise.all([post('/api/mcp'), post('/api/mcp')])
    assert.equal(a.status, 200)
    assert.equal(b.status, 200)
    assert.deepEqual(a.body.servers, b.body.servers)
    assert.equal(callsTo('POST', `/integrated-account/${HUBSPOT_ACCOUNT_ID}/mcp`).length, 1)
    assert.equal(fake.state.servers.length, 2)
  })

  test('a delete sent while a create runs waits for it, and leaves no server', async () => {
    const created = post('/api/mcp')
    const deleted = app.request('/api/mcp', { method: 'DELETE', headers: LOCAL }).then(json)
    await created
    assert.equal((await deleted).body.deleted, 2)
    assert.equal(fake.state.servers.length, 0)
  })
})

describe('a new connection link', () => {
  test('refuses a body that is not JSON, or an account id that is not text', async () => {
    const raw = (body) => app.request('/api/link-token', { method: 'POST', headers: { ...LOCAL, 'Content-Type': 'application/json' }, body }).then(json)
    assert.equal((await raw('{not json')).status, 400)
    assert.equal((await raw('[]')).status, 400)
    assert.equal((await post('/api/link-token', { integrated_account_id: 42 })).status, 400)
    assert.equal((await post('/api/link-token', { integrated_account_id: '' })).status, 400)
    assert.equal(callsTo('POST', '/link-token').length, 0)
    // No body, or {}, is a new connection.
    assert.equal((await post('/api/link-token')).status, 200)
    assert.equal((await post('/api/link-token', {})).status, 200)
    assert.equal(callsTo('POST', '/link-token').length, 2)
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

  test('refuses a signed body that is not an event with an id', async () => {
    const signedRaw = (body) => {
      const v = createHmac('sha256', SECRET).update(body).digest('base64url')
      return app.request('/webhooks/truto', { method: 'POST', body, headers: { 'X-Truto-Signature': `format=sha256,v=${v}` } }).then(json)
    }
    for (const body of ['null', '[]', '"text"', '{"event":"integrated_account:active"}', '{"id":7}']) {
      assert.equal((await signedRaw(body)).status, 400, body)
    }
    // An event with no id is not taken as a duplicate of the last one either.
    assert.equal((await signed(event('e9', 'integrated_account:active'))).body.result, 'active')
  })

  test('refuses a body over 1 MB before reading it', async () => {
    const res = await app.request('/webhooks/truto', { method: 'POST', body: 'x'.repeat(1_000_001) })
    assert.equal(res.status, 413)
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

describe('changes from other sites', () => {
  test('a write from another site\'s page is refused; the app\'s own page and curl go on', async () => {
    const mcp = (origin) => app.request('/api/mcp', { method: 'POST', headers: { ...LOCAL, ...(origin ? { Origin: origin } : {}) } }).then(json)
    const foreign = await mcp('https://evil.example')
    assert.equal(foreign.status, 403)
    assert.equal(foreign.body.code, 'foreign_origin')
    assert.equal((await mcp('null')).status, 403)
    assert.equal(callsTo('POST', `/integrated-account/${HUBSPOT_ACCOUNT_ID}/mcp`).length, 0)
    assert.equal((await mcp('http://127.0.0.1:3000')).status, 200)
    assert.equal((await mcp()).status, 200)
  })
})
