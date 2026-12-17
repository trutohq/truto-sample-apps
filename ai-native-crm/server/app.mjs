// The app's server: the /api routes the pages call, the read-only MCP server
// at /mcp, and the built pages. Only this server holds the Truto API token.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { serveStatic } from '@hono/node-server/serve-static'
import { readEvents } from './calendar.mjs'
import { buildCrm, formatDay } from './crm.mjs'
import { readOwnerEmail, readRecentMessages } from './gmail.mjs'
import { addNote, changeDealStage, createContact, readCompanies, readContacts, readDeals, readPipelines } from './hubspot.mjs'
import { handleMcp } from './mcp.mjs'
import { plainError } from './plainError.mjs'
import { createStore } from './store.mjs'
import { createTrutoClient, neverSent, TrutoApiError } from './truto.mjs'

// The three apps the founder connects. `key` names the source in the app's data.
export const APPS = [
  { key: 'hubspot', integration: 'hubspot', label: 'HubSpot', description: 'Contacts, companies and deals' },
  { key: 'gmail', integration: 'gmail', label: 'Gmail', description: 'Recent email' },
  { key: 'calendar', integration: 'googlecalendar', label: 'Google Calendar', description: 'Meetings' },
]

export const MAX_NOTE_LENGTH = 5000

// A user-facing error with an HTTP status and, for the browser, a code.
class AppError extends Error {
  constructor(status, message, code, details) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

// The host names the browser uses for the app on this computer.
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

export function hostName(header) {
  const value = String(header || '').trim().toLowerCase()
  if (value.startsWith('[')) return value.slice(0, value.indexOf(']') + 1)
  return value.split(':')[0]
}

// The page addresses a write may come from: this computer, on the page port
// (Vite's in `npm run dev`) or the app server's own port (`npm start`).
export function allowedOrigins(ports) {
  const out = new Set()
  for (const port of ports) for (const host of ['127.0.0.1', 'localhost']) out.add(`http://${host}:${port}`)
  return out
}

const statusOf = (account) => (account.status === 'active' ? 'connected' : 'reconnect')

export function createApp({ config, fetchImpl = fetch, sleep, now = () => Date.now(), log = console.log, distDir, callTimeoutMs, maxMessages, maxEvents }) {
  const appOfAccount = new Map()
  // Calls by app during one Refresh, for the log line that counts them.
  let counting = null
  const truto = createTrutoClient({
    token: config.token,
    apiUrl: config.apiUrl,
    fetchImpl,
    sleep,
    log,
    timeoutMs: callTimeoutMs,
    onCall: ({ query }) => {
      if (!counting) return
      const label = appOfAccount.get(query.integrated_account_id) || 'Truto'
      counting[label] = (counting[label] || 0) + 1
    },
  })
  const store = createStore(config.dataFile)
  const origins = allowedOrigins([config.port, ...(config.pagePorts || [])])
  const app = new Hono()

  // What the app read last: { sources: { hubspot, gmail, calendar }, problems, at }.
  // Each source is null when its app is not read. The MCP server answers from it too.
  let snapshot = null
  let crm = null
  let loading = null
  // The founder's address per Gmail account: read once.
  const owners = new Map()

  const currentCrm = () => {
    if (!snapshot) return null
    if (!crm) crm = buildCrm({ ...snapshot.sources, now: now() })
    return crm
  }
  const changed = () => {
    crm = null
  }

  // /api and /mcp answer only on this computer (127.0.0.1 or localhost), so
  // another web page cannot reach them through a name that points here.
  const localOnly = async (c, next) => {
    if (!LOCAL_HOSTS.has(hostName(c.req.header('host')))) {
      return c.json({ error: 'The app answers only on this computer (127.0.0.1 or localhost).', code: 'not_local' }, 403)
    }
    await next()
  }
  // A write from a web page must come from the app's own pages. A call with
  // no Origin (curl, Claude's MCP client) is not a browser page and may go on.
  const sameOrigin = async (c, next) => {
    const origin = c.req.header('origin')
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && origin && !origins.has(origin)) {
      return c.json({ error: 'The app takes changes only from its own pages.', code: 'foreign_origin' }, 403)
    }
    await next()
  }
  app.use('/api/*', localOnly, sameOrigin)
  app.use('/mcp', localOnly, sameOrigin)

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

  // Truto is the source of truth for the founder's connected accounts.
  async function tenantAccounts() {
    const accounts = await truto.listAll('/integrated-account', { tenant_id: config.tenantId })
    for (const account of accounts) {
      appOfAccount.set(account.id, APPS.find((a) => a.integration === account.integration?.name)?.label || account.integration?.name || null)
    }
    return accounts
  }

  // The account of each app: an active one first.
  function accountsByApp(accounts) {
    const out = {}
    for (const a of APPS) {
      const all = accounts.filter((x) => x.integration?.name === a.integration)
      out[a.key] = all.find((x) => x.status === 'active') || all[0] || null
    }
    return out
  }

  async function readSource(key, account) {
    const at = now()
    if (key === 'hubspot') {
      const [contacts, companies, deals, pipelines] = await Promise.all([
        readContacts(truto, account.id),
        readCompanies(truto, account.id),
        readDeals(truto, account.id),
        // Without the pipelines, the stages cannot be changed here, and only
        // HubSpot's default stages are known to be open; the rest still loads.
        readPipelines(truto, account.id).catch((error) => {
          log(`Could not read HubSpot's deal pipelines: ${error.message}`)
          return null
        }),
      ])
      const capped = [
        ['HubSpot contacts', contacts.capped],
        ['HubSpot companies', companies.capped],
        ['HubSpot deals', deals.capped],
      ]
        .filter(([, more]) => more)
        .map(([label]) => label)
      return { accountId: account.id, contacts: contacts.contacts, companies: companies.companies, deals: deals.deals, pipelines, capped }
    }
    if (key === 'gmail') {
      if (!owners.has(account.id)) owners.set(account.id, await readOwnerEmail(truto, account.id))
      const known = await store.messages(account.id)
      const read = await readRecentMessages(truto, account.id, known, { now: at, ...(maxMessages ? { max: maxMessages } : {}) })
      await store.saveMessages(account.id, read.messages)
      return { accountId: account.id, owner: owners.get(account.id), messages: read.messages, windowStart: read.windowStart, newCount: read.newCount, capped: [] }
    }
    const { events, pastCapped, nextCapped } = await readEvents(truto, account.id, { now: at, ...(maxEvents ? { max: maxEvents } : {}) })
    const capped = [...(pastCapped ? ['Calendar: past meetings'] : []), ...(nextCapped ? ['Calendar: next 7 days'] : [])]
    return { accountId: account.id, owner: null, events, pastCapped, capped }
  }

  // Reads every connected app again. One app failing leaves the others shown,
  // with a sentence for the one that failed.
  async function refresh() {
    const byApp = accountsByApp(await tenantAccounts())
    counting = {}
    const sources = { hubspot: null, gmail: null, calendar: null }
    const problems = []
    try {
      await Promise.all(
        APPS.map(async (a) => {
          const account = byApp[a.key]
          if (!account) return problems.push({ app: a.key, label: a.label, code: 'not_connected', error: `Connect ${a.label} on the Connections page.` })
          if (statusOf(account) === 'reconnect') {
            return problems.push({ app: a.key, label: a.label, code: 'needs_reconnect', error: `Reconnect ${a.label} on the Connections page.` })
          }
          try {
            sources[a.key] = await readSource(a.key, account)
          } catch (error) {
            if (!(error instanceof TrutoApiError)) throw error
            // Truto refused the API token itself: every app fails the same way.
            if (error.status === 401 && !error.remote && !error.code) throw error
            log(`Could not read ${a.label}: ${error.message}`)
            problems.push({ app: a.key, label: a.label, ...plainError(error, a.label) })
          }
        })
      )
    } finally {
      const counted = Object.entries(counting).map(([label, n]) => `${label} ${n}`).join(', ')
      log(`Refresh: Truto calls by app: ${counted || 'none'}.${sources.gmail ? ` New Gmail messages read: ${sources.gmail.newCount}.` : ''}`)
      counting = null
    }
    problems.sort((x, y) => APPS.findIndex((a) => a.key === x.app) - APPS.findIndex((a) => a.key === y.app))
    snapshot = { sources, problems, at: new Date(now()).toISOString() }
    changed()
    return snapshot
  }

  // One Refresh at a time: a second caller waits for the one running.
  function load({ fresh = false } = {}) {
    if (snapshot && !fresh && !loading) return Promise.resolve(snapshot)
    if (!loading) loading = refresh().finally(() => (loading = null))
    return loading
  }

  function meta() {
    const s = snapshot.sources
    return {
      refreshedAt: snapshot.at,
      problems: snapshot.problems,
      capped: [...(s.hubspot?.capped || []), ...(s.gmail?.capped || []), ...(s.calendar?.capped || [])],
      connected: Object.fromEntries(APPS.map((a) => [a.key, Boolean(s[a.key])])),
      emailWindowStart: s.gmail?.windowStart || null,
      emailWindowLabel: s.gmail ? formatDay(s.gmail.windowStart) : null,
    }
  }

  app.get('/api/accounts', async (c) => {
    const byApp = accountsByApp(await tenantAccounts())
    c.header('Cache-Control', 'no-store')
    return c.json({
      demo: config.demo === true,
      apps: APPS.map((a) => ({ ...a, account: byApp[a.key] ? { id: byApp[a.key].id, status: statusOf(byApp[a.key]) } : null })),
    })
  })

  app.post('/api/refresh', async (c) => {
    await load({ fresh: true })
    return c.json(meta())
  })

  app.get('/api/today', async (c) => {
    await load()
    const view = currentCrm()
    c.header('Cache-Control', 'no-store')
    return c.json({ ...meta(), meetings: view.meetingsNext, goingCold: view.goingCold, suggested: view.suggested, coldCheck: view.coldCheck })
  })

  app.get('/api/people', async (c) => {
    await load()
    c.header('Cache-Control', 'no-store')
    return c.json({ ...meta(), people: currentCrm().people })
  })

  app.get('/api/deals', async (c) => {
    await load()
    const view = currentCrm()
    c.header('Cache-Control', 'no-store')
    return c.json({ ...meta(), deals: view.deals, coldCheck: view.coldCheck, pipelinesRead: view.pipelinesRead })
  })

  async function readJson(c) {
    try {
      const body = await c.req.json()
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object')
      return body
    } catch {
      throw new AppError(400, 'The request body must be a JSON object.', 'bad_request')
    }
  }

  function requireHubSpot() {
    const hubspot = snapshot?.sources.hubspot
    if (!hubspot) throw new AppError(409, 'Connect HubSpot on the Connections page, then press Refresh.', 'not_connected')
    return hubspot
  }

  // A failed HubSpot write, in plain words.
  function writeError(error) {
    if (!(error instanceof TrutoApiError)) throw error
    if (error.network && !neverSent(error.cause)) {
      return new AppError(
        502,
        'Couldn\'t confirm the change reached HubSpot. Wait a minute, then try again: the app sends the same request, so HubSpot keeps one copy.',
        'unconfirmed',
        error.message
      )
    }
    const plain = plainError(error, 'HubSpot')
    return new AppError(502, `Couldn't save to HubSpot. ${plain.error}`, plain.code, plain.details)
  }

  // Writes that run now, by idempotency key: a double click waits for the first.
  const inFlight = new Map()
  // Keys whose write failed, and how often: the next try sends a new key,
  // since Truto keeps an error answer under its key for 24 hours.
  const failedKeys = new Map()
  const keyOf = (...parts) => createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 40)

  function once(baseKey, write) {
    const failures = failedKeys.get(baseKey) || 0
    const key = failures ? `${baseKey}-r${failures}` : baseKey
    if (!inFlight.has(baseKey)) {
      inFlight.set(
        baseKey,
        write(key)
          .catch((error) => {
            if (!(error instanceof TrutoApiError && error.network && !neverSent(error.cause))) failedKeys.set(baseKey, failures + 1)
            throw writeError(error)
          })
          .finally(() => inFlight.delete(baseKey))
      )
    }
    return inFlight.get(baseKey)
  }

  // "Add to HubSpot" on a suggested contact. The name comes from what the app
  // read, never from the page; the page names the person by email only.
  app.post('/api/contacts', async (c) => {
    const { email } = await readJson(c)
    if (typeof email !== 'string' || !email.includes('@')) throw new AppError(400, 'email must be an email address.', 'bad_request')
    await load()
    const hubspot = requireHubSpot()
    const wanted = email.trim().toLowerCase()
    const existing = hubspot.contacts.find((x) => x.email === wanted)
    if (existing) return c.json({ contact: existing, already: true })
    const suggestion = currentCrm().suggested.find((p) => p.email === wanted)
    if (!suggestion) throw new AppError(404, 'This person is not among the suggested contacts any more. Press Refresh.', 'not_found')
    const [firstName, ...rest] = suggestion.name === suggestion.email ? [] : suggestion.name.split(/\s+/)
    const result = await once(`ai-crm-contact-${keyOf(hubspot.accountId, wanted)}`, async (key) => {
      try {
        return { contact: await createContact(truto, hubspot.accountId, { email: wanted, firstName, lastName: rest.join(' ') || undefined }, key) }
      } catch (error) {
        // HubSpot has the email already (added elsewhere since the last read): read the contacts again.
        if (error instanceof TrutoApiError && error.status === 409) {
          const again = await readContacts(truto, hubspot.accountId)
          const found = again.contacts.find((x) => x.email === wanted)
          if (found) {
            hubspot.contacts = again.contacts
            return { contact: found, already: true }
          }
        }
        throw error
      }
    })
    if (!hubspot.contacts.some((x) => x.id === result.contact.id)) hubspot.contacts.push(result.contact)
    changed()
    return c.json(result)
  })

  // "Add note" on a contact or a deal. The same text on the same record on the
  // same day sends the same idempotency key, so a double click writes one note.
  app.post('/api/notes', async (c) => {
    const { target, id, text } = await readJson(c)
    if (target !== 'contact' && target !== 'deal') throw new AppError(400, 'target must be contact or deal.', 'bad_request')
    if (typeof id !== 'string' || !id) throw new AppError(400, 'id must be a record id.', 'bad_request')
    const body = typeof text === 'string' ? text.trim() : ''
    if (!body) throw new AppError(400, 'Write the note first.', 'bad_request')
    if (body.length > MAX_NOTE_LENGTH) throw new AppError(400, `A note can have at most ${MAX_NOTE_LENGTH} characters.`, 'bad_request')
    await load()
    const hubspot = requireHubSpot()
    const records = target === 'deal' ? hubspot.deals : hubspot.contacts
    if (!records.some((r) => r.id === id)) throw new AppError(404, `That ${target} is not in HubSpot any more. Press Refresh.`, 'not_found')
    const day = new Date(now()).toISOString().slice(0, 10)
    const note = await once(`ai-crm-note-${keyOf(hubspot.accountId, target, id, day, body)}`, (key) =>
      addNote(truto, hubspot.accountId, { target, id, text: body, timestamp: new Date(now()).toISOString() }, key)
    )
    return c.json({ note })
  })

  // A new stage for a deal: only a stage of the deal's own pipeline.
  app.patch('/api/deals/:id/stage', async (c) => {
    const { stage } = await readJson(c)
    if (typeof stage !== 'string' || !stage) throw new AppError(400, 'stage must be a stage id.', 'bad_request')
    await load()
    const hubspot = requireHubSpot()
    const deal = hubspot.deals.find((d) => d.id === c.req.param('id'))
    if (!deal) throw new AppError(404, 'That deal is not in HubSpot any more. Press Refresh.', 'not_found')
    if (!hubspot.pipelines) throw new AppError(409, 'The app couldn\'t read HubSpot\'s deal stages, so it can\'t change them. Press Refresh.', 'no_pipelines')
    const pipeline = hubspot.pipelines.find((p) => p.id === deal.pipeline)
    if (!pipeline?.stages.some((s) => s.id === stage)) throw new AppError(400, 'That stage is not in this deal\'s pipeline.', 'bad_stage')
    if (deal.stage === stage) return c.json({ deal: currentCrm().deals.find((d) => d.id === deal.id) })
    try {
      deal.stage = await changeDealStage(truto, hubspot.accountId, deal.id, stage)
    } catch (error) {
      throw writeError(error)
    }
    changed()
    return c.json({ deal: currentCrm().deals.find((d) => d.id === deal.id) })
  })

  // Link tokens are made here, with the API token; the page gets the link
  // token only to open Truto Link, and never shows, keeps or logs it.
  app.post('/api/link-token', async (c) => {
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
    if (given) {
      const accounts = await tenantAccounts()
      if (!accounts.some((a) => a.id === given)) throw new AppError(404, 'That account is not one of your connections.', 'not_found')
      const { link_token } = await truto.post('/link-token', { integrated_account_id: given })
      return c.json({ link_token })
    }
    const { link_token } = await truto.post('/link-token', { tenant_id: config.tenantId })
    return c.json({ link_token })
  })

  // Disconnect: deletes the account through Truto, then drops all the app read from it.
  app.delete('/api/accounts/:id', async (c) => {
    const accountId = c.req.param('id')
    const accounts = await tenantAccounts()
    const account = accounts.find((a) => a.id === accountId)
    if (!account) throw new AppError(404, 'That account is not one of your connections.', 'not_found')
    try {
      await truto.delete(`/integrated-account/${encodeURIComponent(accountId)}`)
    } catch (error) {
      if (!(error instanceof TrutoApiError && error.status === 404)) throw error
    }
    await store.forget(accountId)
    owners.delete(accountId)
    const gone = APPS.find((a) => a.integration === account.integration?.name)
    if (snapshot && gone && snapshot.sources[gone.key]?.accountId === accountId) {
      snapshot.sources[gone.key] = null
      snapshot.problems = [
        ...snapshot.problems.filter((p) => p.app !== gone.key),
        { app: gone.key, label: gone.label, code: 'not_connected', error: `Connect ${gone.label} on the Connections page.` },
      ]
      changed()
    }
    return c.json({ disconnected: accountId })
  })

  // `npm run demo` only: Connect puts the sample account back, as the demo has
  // no real apps to sign in to. Anywhere else this answers 404.
  app.post('/api/demo/connect', async (c) => {
    if (config.demo !== true || typeof config.restoreDemoAccount !== 'function') throw new AppError(404, 'Not found', 'not_found')
    const body = await readJson(c)
    const chosen = APPS.find((a) => a.integration === body.integration)
    if (!chosen) throw new AppError(400, 'integration must be one of the app\'s three apps.', 'bad_request')
    await config.restoreDemoAccount(chosen.integration)
    return c.json({ connected: chosen.integration })
  })

  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))

  // The read-only MCP server, for Claude. It answers from what the app read
  // last, and never starts a read of its own.
  app.on(['GET', 'DELETE'], '/mcp', (c) =>
    c.json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed: send MCP requests with POST.' }, id: null }, 405, { Allow: 'POST' })
  )
  app.post('/mcp', bodyLimit({ maxSize: 1_000_000, onError: (c) => c.json({ error: 'The body is too large' }, 413) }), (c) =>
    handleMcp(c.req.raw, { crm: currentCrm, now })
  )

  if (distDir && existsSync(distDir)) {
    const root = relative(process.cwd(), distDir) || '.'
    const index = readFileSync(`${distDir}/index.html`, 'utf8')
    app.use('/*', serveStatic({ root }))
    app.get('*', (c) => c.html(index))
  }

  return app
}
