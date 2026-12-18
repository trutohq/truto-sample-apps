// Chasewell's server: the /api routes the browser calls, the Truto webhook
// endpoint, and the built pages. Only this server holds the Truto API token.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { serveStatic } from '@hono/node-server/serve-static'
import { utcToday } from '../shared/ageing.mjs'
import { reminderNoteText } from '../shared/reminder.mjs'
import { buildCollections, joinByEmail } from './collections.mjs'
import { MAX_RECORDS, readContact, readContacts, readHubSpotContact, readReminderNotes, writeReminderNote } from './hubspot.mjs'
import { createServers, deleteOwnServers, isServerLimit, MCP_EXPIRES_IN_DAYS } from './mcp.mjs'
import { readCustomers, readInvoices, readQuickBooksCustomer, readQuickBooksInvoice } from './quickbooks.mjs'
import { createStore, storedAccount } from './store.mjs'
import { plainError } from './plainError.mjs'
import { createTrutoClient, neverSent, TrutoApiError } from './truto.mjs'
import { createCallLog } from './underTheHood.mjs'
import { handleEvent, verifySignature } from './webhooks.mjs'

// The two apps Chasewell connects. For another client, change them here.
export const APPS = [
  { integration: 'hubspot', label: 'HubSpot', description: 'Contacts and reminder notes' },
  { integration: 'quickbooks', label: 'QuickBooks Online', description: 'Customers and invoices' },
]

// A user-facing error with an HTTP status and, for the browser, a code.
class AppError extends Error {
  constructor(status, message, code, details) {
    super(message)
    this.status = status
    this.code = code
    // Raw text behind "Show details", when there is any.
    this.details = details
  }
}

// How long GET /api/collections answers from the last read (without ?fresh=1).
export const COLLECTIONS_FRESH_MS = 60_000

// The largest webhook body Chasewell reads. Truto's account events are a few kilobytes.
export const WEBHOOK_MAX_BYTES = 1_000_000

// What the browser sees of an account's status.
const statusOf = (account) => (account.status === 'needs_reauth' ? 'reconnect' : account.status)

// The host names the browser uses for Chasewell on this computer.
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

// The host name in a Host header, without its port, in lower case; '' when the header is missing.
export function hostName(header) {
  const value = String(header || '').trim().toLowerCase()
  if (value.startsWith('[')) return value.slice(0, value.indexOf(']') + 1)
  return value.split(':')[0]
}

// The host name of an Origin header, in the form hostName() gives; '' when it is not a URL ("null").
export function originHost(origin) {
  try {
    return new URL(origin).hostname.toLowerCase()
  } catch {
    return ''
  }
}

export function createApp({ config, fetchImpl = fetch, sleep, now = () => Date.now(), log = console.log, distDir, callTimeoutMs }) {
  // The app each account belongs to, from the last account list, for Under the hood.
  const appOfAccount = new Map()
  const calls = createCallLog({
    secrets: [config.token, config.webhookSecret],
    accountName: (id) => appOfAccount.get(id) || null,
    now,
  })
  const truto = createTrutoClient({ token: config.token, apiUrl: config.apiUrl, fetchImpl, sleep, onCall: calls.onCall, log, timeoutMs: callTimeoutMs })
  const store = createStore(config.dataFile)
  const app = new Hono()

  // /api answers only on this computer. A tunnel for Truto's webhooks reaches
  // the same server under its own host name: through it, only
  // /webhooks/truto (which checks its signature) answers, never the routes
  // that read customers or make MCP URLs.
  app.use('/api/*', async (c, next) => {
    // The Host header, not the request URL: a request line can name another
    // host (`GET http://localhost/api/...`) than the Host header it carries.
    if (!LOCAL_HOSTS.has(hostName(c.req.header('host')))) {
      return c.json({ error: 'Chasewell answers /api only on this computer (127.0.0.1 or localhost).', code: 'not_local' }, 403)
    }
    // A change from a web page must come from Chasewell's own pages: another
    // site's form could otherwise write a HubSpot note or replace the MCP
    // servers. A call with no Origin (curl) is not a page and may go on.
    const origin = c.req.header('origin')
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && origin && !LOCAL_HOSTS.has(originHost(origin))) {
      return c.json({ error: 'Chasewell takes changes only from its own pages.', code: 'foreign_origin' }, 403)
    }
    await next()
  })

  // Under the hood: the Truto calls behind each /api answer, redacted.
  app.get('/api/under-the-hood', (c) => {
    c.header('Cache-Control', 'no-store')
    return c.json({ requests: calls.requests() })
  })
  app.use('/api/*', calls.middleware)

  // The last collections read from Truto. "Mark as reminded" builds its note
  // from it, never from text the browser sends.
  let snapshot = null
  // Reminder keys whose note write failed, and how many times, so the next try uses a new key.
  const failedReminders = new Map()
  // Reminder writes still running, by contact and day.
  const remindersInFlight = new Map()

  // Errors in plain words (server/plainError.mjs), with Truto's own text in `details`.
  app.onError((error, c) => {
    if (error instanceof AppError) {
      return c.json({ error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) }, error.status)
    }
    if (error instanceof TrutoApiError) {
      log(`Truto error: ${error.message}`)
      return c.json({ ...plainError(error, appOfAccount.get(error.accountId)), truto_status: error.status }, 502)
    }
    log(`Unexpected error: ${error.stack || error.message}`)
    return c.json(plainError(error), 500)
  })

  // Truto is the source of truth for the tenant's accounts; webhooks keep the store current in between.
  async function tenantAccounts() {
    const accounts = await truto.listAll('/integrated-account', { tenant_id: config.tenantId })
    for (const account of accounts) {
      appOfAccount.set(account.id, APPS.find((a) => a.integration === account.integration?.name)?.label || account.integration?.name || null)
      await store.upsert(storedAccount(account, statusOf(account)))
    }
    return accounts
  }

  function requireConnected(accounts) {
    const byApp = Object.fromEntries(APPS.map((a) => [a.integration, accounts.find((x) => x.integration?.name === a.integration)]))
    const missing = APPS.filter((a) => !byApp[a.integration])
    if (missing.length) {
      throw new AppError(409, `Connect ${missing.map((a) => a.label).join(' and ')} to see who owes you money.`, 'not_connected')
    }
    const reconnect = APPS.filter((a) => statusOf(byApp[a.integration]) === 'reconnect')
    if (reconnect.length) {
      throw new AppError(409, `Reconnect ${reconnect.map((a) => a.label).join(' and ')} to load your collections.`, 'needs_reconnect')
    }
    return { crm: byApp.hubspot, accounting: byApp.quickbooks }
  }

  // The collections are kept for COLLECTIONS_FRESH_MS, so moving between
  // pages does not read every list again. The account list is still read each
  // time (one call): a reconnect or a new account reads everything again.
  // `fresh` (the Refresh button) always reads again. Returns the snapshot it read or kept.
  async function loadCollections({ fresh = true } = {}) {
    const { crm, accounting } = requireConnected(await tenantAccounts())
    const accountsKey = `${crm.id}|${accounting.id}`
    if (!fresh && snapshot && snapshot.accountsKey === accountsKey && now() - snapshot.at < COLLECTIONS_FRESH_MS) {
      return snapshot
    }
    const [contacts, customers, invoices] = await Promise.all([
      readContacts(truto, crm.id).then((list) => list.map(readHubSpotContact)),
      readCustomers(truto, accounting.id).then((list) => list.map(readQuickBooksCustomer)),
      readInvoices(truto, accounting.id).then((list) => list.map(readQuickBooksInvoice)),
    ])
    // Each list stops at MAX_RECORDS. The screens say which lists reached it,
    // since totals and matches can then miss records.
    const capped = [
      ['HubSpot contacts', contacts],
      ['QuickBooks customers', customers],
      ['QuickBooks invoices', invoices],
    ]
      .filter(([, list]) => list.length >= MAX_RECORDS)
      .map(([label]) => label)
    const today = utcToday(now())
    const joined = joinByEmail({ contacts, customers })
    // Read reminder notes only for the contacts of customers who owe money.
    const owing = new Set(invoices.filter((i) => i.balance > 0).map((i) => i.customerId))
    const owingContacts = joined.customers.filter((j) => j.contact && owing.has(j.customer.id)).map((j) => j.contact)
    const reminders = await readReminderNotes(truto, crm.id, owingContacts, { log })
    // Customers whose reminder history is incomplete: the screens say how many.
    const remindersMissing = joined.customers.filter((j) => j.contact && owing.has(j.customer.id) && reminders.missing.has(j.contact.id)).length
    const collections = {
      ...buildCollections({ joined, invoices, remindersByContact: reminders.notes, historyMissing: reminders.missing, today }),
      capped,
      maxRecords: MAX_RECORDS,
      remindersMissing,
      // All invoices read, paid ones too: none means nothing is billed yet,
      // which the screens say instead of "every invoice is paid".
      invoicesRead: invoices.length,
    }
    snapshot = { at: now(), crm, accountsKey, collections }
    return snapshot
  }

  app.get('/api/accounts', async (c) => {
    const accounts = await tenantAccounts()
    return c.json({
      // demo: true only under `npm run demo` (sample data, no real accounts).
      workspace: { name: config.businessName, tenantId: config.tenantId, demo: config.demo === true },
      apps: APPS.map((a) => {
        const account = accounts.find((x) => x.integration?.name === a.integration)
        return { ...a, account: account ? { id: account.id, status: statusOf(account) } : null }
      }),
    })
  })

  // Link tokens are made here, with the API token; the browser only gets the link token.
  // With an account id, the token reconnects that account, once it is checked to be the tenant's own.
  app.post('/api/link-token', async (c) => {
    // No body is a new connection. A body that is not JSON, or an account id
    // that is not text, is refused: read as "no account", it would start a new
    // connection where the page asked to reconnect one.
    const text = await c.req.text()
    let body = {}
    if (text.trim()) {
      try {
        body = JSON.parse(text)
      } catch {
        throw new AppError(400, 'The request body is not JSON.', 'bad_request')
      }
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError(400, 'The request body must be a JSON object.', 'bad_request')
    const given = body.integrated_account_id
    if (given !== undefined && given !== null && (typeof given !== 'string' || !given)) {
      throw new AppError(400, 'integrated_account_id must be an account id.', 'bad_request')
    }
    const accountId = given || null
    if (accountId) {
      const accounts = await tenantAccounts()
      if (!accounts.some((a) => a.id === accountId)) throw new AppError(404, 'That account is not one of this workspace\'s connections.', 'not_found')
      const { link_token } = await truto.post('/link-token', { integrated_account_id: accountId })
      return c.json({ link_token })
    }
    const { link_token } = await truto.post('/link-token', { tenant_id: config.tenantId })
    return c.json({ link_token })
  })

  // Disconnect: deletes the integrated account through Truto, then forgets
  // what Chasewell kept of it. Truto's API token can delete any tenant's
  // account in its environment, so the tenant check here is the only thing
  // that keeps one workspace from disconnecting another's.
  app.delete('/api/accounts/:id', async (c) => {
    const accountId = c.req.param('id')
    const accounts = await tenantAccounts()
    if (!accounts.some((a) => a.id === accountId)) throw new AppError(404, 'That account is not one of this workspace\'s connections.', 'not_found')
    try {
      await truto.delete(`/integrated-account/${encodeURIComponent(accountId)}`)
    } catch (error) {
      // Gone already (deleted elsewhere since the list was read): the account is disconnected.
      if (!(error instanceof TrutoApiError && error.status === 404)) throw error
    }
    await store.remove(accountId)
    appOfAccount.delete(accountId)
    // The collections were read from this account: read them again next time.
    snapshot = null
    return c.json({ disconnected: accountId })
  })

  // `npm run demo` only: Connect puts the sample account back, as the demo
  // has no real apps to sign in to. Any other workspace answers 404.
  app.post('/api/demo/connect', async (c) => {
    if (config.demo !== true || typeof config.restoreDemoAccount !== 'function') throw new AppError(404, 'Not found', 'not_found')
    let body
    try {
      body = await c.req.json()
    } catch {
      throw new AppError(400, 'The request body is not JSON.', 'bad_request')
    }
    const chosen = APPS.find((a) => a.integration === body?.integration)
    if (!chosen) throw new AppError(400, 'integration must be one of Chasewell\'s apps.', 'bad_request')
    await config.restoreDemoAccount(chosen.integration)
    snapshot = null
    return c.json({ connected: chosen.integration })
  })

  app.get('/api/collections', async (c) => {
    const { collections } = await loadCollections({ fresh: c.req.query('fresh') === '1' })
    c.header('Cache-Control', 'no-store')
    return c.json({ ...collections, today: utcToday(now()), business: config.businessName })
  })

  // "Mark as reminded": one note on the customer's HubSpot contact.
  app.post('/api/customers/:id/reminders', async (c) => {
    const id = c.req.param('id')
    // Use the data the screen showed when it is fresh (10 minutes), else read it again.
    // Each read keeps its own snapshot: a webhook can clear `snapshot` while a read waits.
    let read = snapshot && now() - snapshot.at <= 10 * 60_000 ? snapshot : await loadCollections()
    let customer = read.collections.customers.find((x) => x.id === id)
    if (!customer) {
      read = await loadCollections()
      customer = read.collections.customers.find((x) => x.id === id)
    }
    if (!customer) throw new AppError(404, 'This customer no longer owes money, or is not in QuickBooks.', 'not_found')
    if (!customer.contact) throw new AppError(409, 'This customer has no HubSpot contact with the same email, so there is nowhere to write the note.', 'no_contact')

    const today = utcToday(now())
    // Reminded today already (another tab, or a click the page had not seen):
    // answer with that note and write nothing.
    const todays = remindedOn(customer.reminders, today)
    if (todays) return c.json({ note: todays, lastReminder: customer.lastReminder })
    // A second request for the same contact and day while the first is still
    // writing (a double click, two tabs) waits for it and gets its answer.
    const flightKey = `${customer.contact.id}|${today}`
    let flight = remindersInFlight.get(flightKey)
    if (!flight) {
      // The HubSpot account is read now: a webhook can clear the snapshot while
      // the write waits for Truto.
      flight = remind(customer, today, read.crm.id).finally(() => remindersInFlight.delete(flightKey))
      remindersInFlight.set(flightKey, flight)
    }
    return c.json(await flight)
  })

  // A reminder note dated `today` among `notes`, if there is one.
  const remindedOn = (notes, today) => notes.find((n) => String(n.at || '').slice(0, 10) === today) || null

  // Writes the customer's reminder note for today; returns { note, lastReminder }.
  async function remind(customer, today, crmId) {
    const text = reminderNoteText({ date: today, invoices: customer.invoices })
    // The same reminder (contact, invoices, day) sends the same key, so a
    // double click writes one note, not two. Truto keeps an error answer under
    // its key for 24 hours too, so once a try has failed the next click gets
    // a new key (`-r1`, `-r2`): after a reconnect, the next click can succeed.
    const baseKey = `chasewell-reminder-${createHash('sha256')
      .update([customer.contact.id, today, ...customer.invoices.map((i) => `${i.id}:${i.balance}`)].join('|'))
      .digest('hex')
      .slice(0, 40)}`
    const failures = failedReminders.get(baseKey) || 0
    const idempotencyKey = failures ? `${baseKey}-r${failures}` : baseKey
    // A new key can write a second note when the failed try did write one
    // (the app wrote it, then Truto answered an error): read the contact's
    // notes again first, and keep the note that is there.
    if (failures) {
      const contact = await readContact(truto, crmId, customer.contact.id)
      const { notes } = await readReminderNotes(truto, crmId, [contact], { log })
      const written = remindedOn(notes.get(contact.id) || [], today)
      if (written) return keepNote(customer, written)
    }
    let note
    try {
      note = await writeReminderNote(truto, crmId, {
        contactId: customer.contact.id,
        text,
        timestamp: new Date(now()).toISOString(),
        idempotencyKey,
      })
    } catch (error) {
      // The connection dropped after the write may have reached Truto: keep the
      // same key, so the next click gets the first write's note from Truto
      // when it went through, and writes it when it did not.
      if (error instanceof TrutoApiError && error.network && !neverSent(error.cause)) {
        const why = error.timedOut ? 'Truto didn\'t answer in time' : 'the connection to Truto dropped'
        throw new AppError(
          502,
          `Couldn't confirm the note reached HubSpot: ${why}. Wait a minute, then mark as reminded again: Chasewell sends the same request, so HubSpot keeps one note.`,
          'unconfirmed',
          error.message
        )
      }
      // Count a failure once, even when a double click failed twice on the same key.
      if ((failedReminders.get(baseKey) || 0) === failures) failedReminders.set(baseKey, failures + 1)
      if (error instanceof TrutoApiError) {
        const missingScope = error.status === 403 || /MISSING_SCOPES/.test(JSON.stringify(error.body || ''))
        if (missingScope) {
          throw new AppError(
            502,
            'Couldn\'t write the note to HubSpot. HubSpot did not allow Chasewell to add notes. Reconnect HubSpot and approve all the access it asks for.',
            'missing_scope',
            error.message
          )
        }
        const plain = plainError(error, 'HubSpot')
        throw new AppError(502, `Couldn't write the note to HubSpot. ${plain.error}`, plain.code, plain.details)
      }
      throw error
    }
    return keepNote(customer, { ...note, text: note.text || text, at: note.at || new Date(now()).toISOString() })
  }

  // Adds the note to the customer's reminders the screens read.
  function keepNote(customer, note) {
    if (!customer.reminders.some((r) => r.id === note.id)) customer.reminders.unshift(note)
    customer.lastReminder = customer.reminders[0].at
    return { note, lastReminder: customer.lastReminder }
  }

  // The MCP create still running, if any. A second click (or a second tab)
  // gets the same servers instead of replacing them halfway, and a delete
  // waits for it, so no server made by it is left behind.
  let mcpFlight = null

  async function makeServers() {
    const accounts = (await tenantAccounts()).filter((a) => a.status === 'active')
    if (accounts.length === 0) throw new AppError(409, 'Connect an app first, on the Connections page.', 'not_connected')
    try {
      return await createServers(truto, accounts, { now: now(), log })
    } catch (error) {
      if (isServerLimit(error)) {
        const appName = appOfAccount.get(error.accountId) || 'The connected app'
        throw new AppError(
          409,
          `${appName} already has as many MCP servers as Truto allows on one connection, and the others were not made by Chasewell. Delete some in the Truto dashboard, or ask Truto to raise the limit.`,
          'mcp_limit',
          error.message
        )
      }
      throw error
    }
  }

  app.post('/api/mcp', async (c) => {
    if (!mcpFlight) mcpFlight = makeServers().finally(() => { mcpFlight = null })
    const result = await mcpFlight
    c.header('Cache-Control', 'no-store')
    return c.json({ ...result, expiresInDays: MCP_EXPIRES_IN_DAYS })
  })

  app.delete('/api/mcp', async (c) => {
    if (mcpFlight) await mcpFlight.catch(() => {})
    let deleted = 0
    for (const account of await tenantAccounts()) deleted += await deleteOwnServers(truto, account.id)
    return c.json({ deleted })
  })

  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))

  // Truto webhooks: verify the signature on the raw bytes before reading anything.
  // Anyone who finds the tunnel's address can post here, so a body over
  // WEBHOOK_MAX_BYTES is refused before it is read into memory.
  const webhookLimit = bodyLimit({
    maxSize: WEBHOOK_MAX_BYTES,
    onError: (c) => c.json({ error: 'The body is too large' }, 413),
  })
  app.post('/webhooks/truto', webhookLimit, async (c) => {
    const raw = Buffer.from(await c.req.arrayBuffer())
    if (!verifySignature(c.req.header('x-truto-signature'), config.webhookSecret, raw)) {
      return c.json({ error: 'Invalid signature' }, 401)
    }
    let event
    try {
      event = JSON.parse(raw.toString('utf8'))
    } catch {
      return c.json({ error: 'The body is not JSON' }, 400)
    }
    // Every Truto event is an object with a string id; anything else is not one.
    if (!event || typeof event !== 'object' || Array.isArray(event) || typeof event.id !== 'string' || !event.id) {
      return c.json({ error: 'The body is not a Truto event' }, 400)
    }
    const result = await handleEvent(event, { store, tenantId: config.tenantId })
    // An account changed: the next collections read goes to the apps again.
    snapshot = null
    return c.json({ result })
  })

  // The built pages (`npm run build`), with index.html for every page path.
  if (distDir && existsSync(distDir)) {
    const root = relative(process.cwd(), distDir) || '.'
    const index = readFileSync(`${distDir}/index.html`, 'utf8')
    app.use('/*', serveStatic({ root }))
    app.get('*', (c) => c.html(index))
  }

  return app
}
