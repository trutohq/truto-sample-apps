// The demo app: three pages and a webhook endpoint, on Hono.
import { readFile } from 'node:fs/promises'
import { Hono } from 'hono'
import { APPS, contactsWithOpenInvoices, readHubSpotContact, readQuickBooksCustomer, readQuickBooksInvoice } from './integrations.mjs'
import { createStore, storedAccount } from './store.mjs'
import { createTrutoClient, redact, TrutoApiError } from './truto.mjs'
import { SETUP_HTML, SETUP_MD } from './setup.mjs'
import { agentPage, connectPage, customersPage, setupPage } from './views.mjs'
import { handleEvent, verifySignature } from './webhooks.mjs'

// Every MCP server the app makes carries this name, so it can find and
// replace its own servers and leave others alone.
export const MCP_SERVER_NAME = 'truto-partner-demo'
export const MCP_EXPIRES_IN_DAYS = 7
const MAX_RECORDS = 500

const connectJs = await readFile(new URL('../public/connect.js', import.meta.url), 'utf8')
const setupJs = await readFile(new URL('../public/setup.js', import.meta.url), 'utf8')

export function createApp({ config, fetchImpl = fetch, sleep, now = () => Date.now(), log = console.log }) {
  const truto = createTrutoClient({ token: config.token, apiUrl: config.apiUrl, fetchImpl, sleep })
  const store = createStore(config.dataFile)
  const app = new Hono()

  const tenantAccounts = () => truto.listAll('/integrated-account', { tenant_id: config.tenantId })
  const message = (error) => (error instanceof TrutoApiError ? error.message : `Something went wrong: ${error.message}`)

  app.get('/connect.js', (c) => c.body(connectJs, 200, { 'Content-Type': 'text/javascript; charset=utf-8' }))

  // Make this for yourself: the prompt that rebuilds this app. No Truto call.
  app.get('/setup', (c) => c.html(setupPage({ markdown: SETUP_MD, html: SETUP_HTML })))
  app.get('/setup.js', (c) => c.body(setupJs, 200, { 'Content-Type': 'text/javascript; charset=utf-8' }))
  app.get('/SETUP.md', (c) =>
    c.body(SETUP_MD, 200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': 'attachment; filename="SETUP.md"' })
  )

  // Connect apps. Truto is the source of truth for the tenant's accounts:
  // the page reads them, and webhooks keep the store current in between.
  app.get('/', async (c) => {
    const apps = [
      { integration: APPS.crm.integration, label: 'HubSpot' },
      { integration: APPS.accounting.integration, label: 'QuickBooks' },
    ]
    try {
      for (const account of await tenantAccounts()) {
        await store.upsert(storedAccount(account, account.status === 'needs_reauth' ? 'reconnect' : account.status))
      }
      return c.html(connectPage({ accounts: await store.list(), apps }))
    } catch (error) {
      return c.html(connectPage({ accounts: await store.list(), apps, error: message(error) }), 502)
    }
  })

  // Link tokens are made here, with the API token; the browser only gets the link token.
  app.post('/api/link-token', async (c) => {
    try {
      const { link_token } = await truto.post('/link-token', { tenant_id: config.tenantId })
      return c.json({ link_token })
    } catch (error) {
      return c.json({ error: message(error) }, 502)
    }
  })

  // Customers: CRM contacts next to their unpaid invoices, through the Proxy API.
  app.get('/customers', async (c) => {
    try {
      const accounts = await tenantAccounts()
      const find = (integration) => {
        const account = accounts.find((a) => a.integration?.name === integration)
        if (!account) throw new Error(`Connect ${integration === 'hubspot' ? 'HubSpot' : 'QuickBooks'} first, on the Connect apps page.`)
        return account
      }
      const crm = find(APPS.crm.integration)
      const accounting = find(APPS.accounting.integration)
      const read = (account, resource, query = {}) =>
        truto.listAll(`/proxy/${encodeURIComponent(resource)}`, { ...query, integrated_account_id: account.id, limit: 100 }, { max: MAX_RECORDS })
      const [contacts, customers, invoices] = await Promise.all([
        read(crm, APPS.crm.contacts, APPS.crm.contactsQuery),
        read(accounting, APPS.accounting.customers),
        read(accounting, APPS.accounting.invoices),
      ])
      const rows = contactsWithOpenInvoices({
        contacts: contacts.map(readHubSpotContact),
        customers: customers.map(readQuickBooksCustomer),
        invoices: invoices.map(readQuickBooksInvoice),
      })
      return c.html(customersPage({ rows, counts: { contacts: contacts.length, customers: customers.length, invoices: invoices.length } }))
    } catch (error) {
      return c.html(customersPage({ error: error instanceof TrutoApiError ? error.message : error.message }), error instanceof TrutoApiError ? 502 : 409)
    }
  })

  app.get('/agent', (c) => c.html(agentPage({ expiresInDays: MCP_EXPIRES_IN_DAYS })))

  // Deletes this app's earlier servers on an account, so they never pile up
  // against the plan's limit per account.
  async function deleteOwnServers(accountId) {
    const servers = await truto.listAll(`/integrated-account/${accountId}/mcp`)
    const own = servers.filter((s) => s.name === MCP_SERVER_NAME)
    for (const server of own) await truto.delete(`/integrated-account/${accountId}/mcp/${server.id}`)
    return own.length
  }

  // One read-only MCP server per connected account. The URLs are shown once and never stored.
  app.post('/api/mcp', async (c) => {
    try {
      const accounts = (await tenantAccounts()).filter((a) => a.status === 'active')
      if (accounts.length === 0) throw new Error('Connect an app first, on the Connect apps page.')
      const servers = []
      for (const account of accounts) {
        await deleteOwnServers(account.id)
        const created = await truto.post(`/integrated-account/${account.id}/mcp`, {
          name: MCP_SERVER_NAME,
          config: { methods: ['read'] },
          expires_at: new Date(now() + MCP_EXPIRES_IN_DAYS * 86_400_000).toISOString(),
        })
        servers.push({ key: `${account.integration?.name || 'app'}-${account.id.slice(0, 8)}`, url: created.url })
        log(`Created MCP server ${redact(created.url)} for account ${account.id}`)
      }
      c.header('Cache-Control', 'no-store')
      return c.html(agentPage({ servers, snippets: clientSnippets(servers), expiresInDays: MCP_EXPIRES_IN_DAYS }))
    } catch (error) {
      return c.html(agentPage({ error: message(error), expiresInDays: MCP_EXPIRES_IN_DAYS }), error instanceof TrutoApiError ? 502 : 409)
    }
  })

  app.post('/api/mcp/delete', async (c) => {
    try {
      let deleted = 0
      for (const account of await tenantAccounts()) deleted += await deleteOwnServers(account.id)
      return c.html(agentPage({ deleted, expiresInDays: MCP_EXPIRES_IN_DAYS }))
    } catch (error) {
      return c.html(agentPage({ error: message(error), expiresInDays: MCP_EXPIRES_IN_DAYS }), 502)
    }
  })

  // Truto webhooks: verify the signature on the raw bytes before reading anything.
  app.post('/webhooks/truto', async (c) => {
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
    const result = await handleEvent(event, { store, tenantId: config.tenantId })
    return c.json({ result })
  })

  return app
}

export function clientSnippets(servers) {
  return {
    claudeCode: servers.map((s) => `claude mcp add --transport http ${s.key} ${s.url}`).join('\n\n'),
    cursor: JSON.stringify({ mcpServers: Object.fromEntries(servers.map((s) => [s.key, { url: s.url }])) }, null, 2),
  }
}
