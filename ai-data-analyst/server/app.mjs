// The analyst's server: the /api routes the browser calls, and the built
// pages. Only this server holds the Truto API token and the Anthropic API key;
// the browser never gets either, and neither goes to Claude or to the log.
import { existsSync, readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { serveStatic } from '@hono/node-server/serve-static'
import { askClaude, createAnthropicClient, MAX_QUESTION_LENGTH, QUESTION_TIMEOUT_MS, REQUEST_TIMEOUT_MS } from './analyst.mjs'
import { NO_KEY_MESSAGE, plainAnthropicError } from './anthropicError.mjs'
import { APPS, appLabel, createDataset, mergeTables, TABLES, truncationNotes } from './dataset.mjs'
import { plainError } from './plainError.mjs'
import { answerReadyMade, READY_MADE } from './readyMade.mjs'
import { createTrutoClient, TrutoApiError } from './truto.mjs'

// A user-facing error with an HTTP status and, for the browser, a code.
export class AppError extends Error {
  constructor(status, message, code, details) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

// The largest request body the API reads.
export const MAX_BODY_BYTES = 16_000

// The host names the browser uses for the app on this computer.
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

// The host name in a Host header, without its port, in lower case; '' when the header is missing.
export function hostName(header) {
  const value = String(header || '').trim().toLowerCase()
  if (value.startsWith('[')) return value.slice(0, value.indexOf(']') + 1)
  return value.split(':')[0]
}

function originIsLocal(origin) {
  try {
    const url = new URL(origin)
    return (url.protocol === 'http:' || url.protocol === 'https:') && LOCAL_HOSTS.has(url.hostname.toLowerCase())
  } catch {
    return false
  }
}

const utcToday = () => new Date().toISOString().slice(0, 10)
// What the browser sees of an account's status.
const statusOf = (account) => (account?.status === 'needs_reauth' ? 'reconnect' : account?.status || 'active')

export function createApp({
  config,
  fetchImpl = fetch,
  sleep,
  now = () => Date.now(),
  today = utcToday,
  log = console.log,
  distDir,
  callTimeoutMs,
  // For the tests: a fetch for Anthropic, and shorter time limits.
  anthropicFetch,
  questionTimeoutMs = QUESTION_TIMEOUT_MS,
  requestTimeoutMs = REQUEST_TIMEOUT_MS,
}) {
  const truto = createTrutoClient({ token: config.token, apiUrl: config.apiUrl, fetchImpl, sleep, log, timeoutMs: callTimeoutMs })
  const dataset = createDataset({ truto, today, now })
  const anthropic = config.anthropicKey && !config.demo ? createAnthropicClient({ apiKey: config.anthropicKey, baseURL: config.anthropicUrl, fetchImpl: anthropicFetch }) : null
  // The app of each account, from the last account list, so an error can name it.
  const appOfAccount = new Map()
  const app = new Hono()

  // /api answers only on this computer. The Host header, not the request URL:
  // a request line can name another host than the Host header it carries.
  app.use('/api/*', async (c, next) => {
    if (!LOCAL_HOSTS.has(hostName(c.req.header('host')))) {
      return c.json({ error: 'The app answers /api only on this computer (127.0.0.1 or localhost).', code: 'not_local' }, 403)
    }
    await next()
  })

  // A POST must come from the app's own pages: JSON, from a local origin, and
  // not from another site. A form or a page on another site that posts here
  // (and spends the Anthropic key) is refused.
  app.use('/api/*', async (c, next) => {
    if (c.req.method === 'POST') {
      const type = String(c.req.header('content-type') || '').split(';')[0].trim().toLowerCase()
      if (type !== 'application/json') return c.json({ error: 'Send the request as JSON (Content-Type: application/json).', code: 'not_json' }, 415)
      const origin = c.req.header('origin')
      if (origin !== undefined && !originIsLocal(origin)) return c.json({ error: 'The app takes requests only from its own pages.', code: 'not_local_origin' }, 403)
      if (String(c.req.header('sec-fetch-site') || '').toLowerCase() === 'cross-site') {
        return c.json({ error: 'The app takes requests only from its own pages.', code: 'cross_site' }, 403)
      }
    }
    await next()
  })
  app.use('/api/*', bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: 'The request is too large.', code: 'too_large' }, 413) }))

  // Errors in plain words, with the raw text in `details`.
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

  async function readBody(c) {
    let body
    try {
      body = JSON.parse((await c.req.text()) || '{}')
    } catch {
      throw new AppError(400, 'The request body is not JSON.', 'bad_request')
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError(400, 'The request body must be a JSON object.', 'bad_request')
    return body
  }

  // The tenant's accounts for the three apps; Truto is the source of truth.
  async function tenantAccounts() {
    const accounts = await truto.listAll('/integrated-account', { tenant_id: config.tenantId })
    const ours = accounts.filter((a) => APPS.some((x) => x.integration === a.integration?.name))
    for (const a of ours) appOfAccount.set(a.id, appLabel(a.integration.name))
    dataset.keepOnly(ours.map((a) => a.id))
    return ours
  }

  // Reads the accounts that were never read (or all of them with `fresh`),
  // and waits for reads another request started. A failed read keeps the
  // last good data; its error is kept for the page.
  async function loadData({ fresh = false } = {}) {
    const accounts = await tenantAccounts()
    const toRead = accounts.filter((a) => fresh || dataset.isReading(a.id) || !dataset.get(a.id)?.tables)
    const failures = []
    await Promise.all(
      toRead.map((a) =>
        dataset.read(a).catch((error) => {
          log(`Could not read ${appLabel(a.integration.name)}: ${error.message}`)
          failures.push(error)
        }),
      ),
    )
    // Nothing could be read at all: say why, as for any Truto error.
    const usable = accounts.filter((a) => dataset.get(a.id)?.tables)
    if (accounts.length && !usable.length && failures.length) throw failures[0]
    return { accounts, usable }
  }

  function connectionsView(accounts) {
    return APPS.map((a) => {
      const account = accounts.find((x) => x.integration?.name === a.integration)
      const entry = account ? dataset.get(account.id) : null
      return {
        integration: a.integration,
        label: a.label,
        description: a.description,
        account: account
          ? {
              id: account.id,
              status: statusOf(account),
              read_at: entry?.readAt ? new Date(entry.readAt).toISOString() : null,
              counts: entry?.tables ? Object.fromEntries(Object.entries(entry.tables).map(([name, rows]) => [TABLES[name].label, rows.length])) : null,
              truncated: entry?.truncated?.map((name) => TABLES[name]?.label || name) || [],
              error: entry?.error ? plainError(entry.error, a.label) : null,
            }
          : null,
      }
    })
  }

  // The data a question runs on, and notes about what it leaves out.
  function questionData(accounts, usable) {
    const entries = usable.map((a) => dataset.get(a.id))
    const notes = truncationNotes(entries)
    for (const a of accounts) {
      const entry = dataset.get(a.id)
      if (entry?.error) {
        const label = appLabel(a.integration.name)
        notes.push(entry.tables ? `${label} couldn't be read just now, so its data is from the last read. ${plainError(entry.error, label).error}` : `${label} couldn't be read, so it is left out. ${plainError(entry.error, label).error}`)
      }
    }
    return { tables: mergeTables(entries), connected: usable.map((a) => a.integration.name), notes }
  }

  app.get('/api/status', (c) => c.json({ demo: Boolean(config.demo), free_questions: Boolean(anthropic), apps: APPS.map(({ integration, label, description }) => ({ integration, label, description })) }))

  app.get('/api/connections', async (c) => {
    const { accounts } = await loadData()
    return c.json({ connections: connectionsView(accounts) })
  })

  app.post('/api/refresh', async (c) => {
    const { accounts } = await loadData({ fresh: true })
    return c.json({ connections: connectionsView(accounts) })
  })

  app.post('/api/link-token', async (c) => {
    if (config.demo) throw new AppError(409, 'The demo has its sample apps connected already. To connect your own, run the app with your Truto API token.', 'demo')
    const body = await readBody(c)
    const given = body.integrated_account_id
    if (given !== undefined && given !== null && (typeof given !== 'string' || !given)) throw new AppError(400, 'integrated_account_id must be an account id.', 'bad_request')
    if (given) {
      const accounts = await tenantAccounts()
      if (!accounts.some((a) => a.id === given)) throw new AppError(404, 'That account is not one of this app\'s connections.', 'not_found')
      const { link_token } = await truto.post('/link-token', { integrated_account_id: given })
      return c.json({ link_token })
    }
    const { link_token } = await truto.post('/link-token', { tenant_id: config.tenantId })
    return c.json({ link_token })
  })

  app.get('/api/questions', (c) => c.json({ questions: READY_MADE.map(({ id, question, needs }) => ({ id, question, needs })) }))

  app.post('/api/ask', async (c) => {
    const body = await readBody(c)
    const readyMadeId = body.ready_made_id
    const question = typeof body.question === 'string' ? body.question.trim() : ''
    if (readyMadeId !== undefined) {
      if (typeof readyMadeId !== 'string' || !READY_MADE.some((q) => q.id === readyMadeId)) throw new AppError(400, 'There is no such ready-made question.', 'bad_request')
    } else {
      if (!question) throw new AppError(400, 'Type a question first.', 'bad_request')
      if (question.length > MAX_QUESTION_LENGTH) throw new AppError(400, `Keep the question under ${MAX_QUESTION_LENGTH} characters.`, 'bad_request')
      if (!anthropic) {
        throw config.demo
          ? new AppError(409, 'Free questions are off in the demo. Pick one of the ready-made questions, or run the app with your own Anthropic API key.', 'demo')
          : new AppError(409, NO_KEY_MESSAGE, 'no_key')
      }
    }
    const { accounts, usable } = await loadData()
    if (!accounts.length) throw new AppError(409, 'No app is connected yet. Connect HubSpot, Stripe or Zendesk on the Connections page first.', 'not_connected')
    const { tables, connected, notes } = questionData(accounts, usable)
    const day = today()

    if (readyMadeId !== undefined) {
      const answer = answerReadyMade(readyMadeId, { tables, today: day, connected })
      return c.json({ answer: { ...answer, notes } })
    }

    const missingApps = APPS.filter((a) => !connected.includes(a.integration)).map((a) => a.label)
    try {
      const answer = await askClaude({ client: anthropic, model: config.model, tables, question, today: day, notes, missingApps, now, questionTimeoutMs, requestTimeoutMs, log })
      return c.json({ answer: { question, missing: [], ...answer, notes } })
    } catch (error) {
      const plain = plainAnthropicError(error)
      log(`Claude could not answer: ${plain.code}${error?.status ? ` (${error.status})` : ''}`)
      return c.json(plain, plain.code === 'timeout' ? 504 : 502)
    }
  })

  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))

  // The built pages (`npm run build`), with index.html for every page path.
  if (distDir && existsSync(distDir)) {
    const root = relative(process.cwd(), distDir) || '.'
    const index = readFileSync(`${distDir}/index.html`, 'utf8')
    app.use('/*', serveStatic({ root }))
    app.get('*', (c) => c.html(index))
  }

  return app
}
