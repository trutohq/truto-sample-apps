// The helpdesk's server: the /api routes the pages call, and the built pages.
// Only this server holds the Truto API token and the Anthropic key.
import { existsSync, readFileSync } from 'node:fs'
import { relative } from 'node:path'
import Anthropic from '@anthropic-ai/sdk'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { serveStatic } from '@hono/node-server/serve-static'
import { z } from 'zod'
import { createAssistant, HR_REASONS } from './assistant.mjs'
import { createCannedAssistant } from './cannedAssistant.mjs'
import { AppError, SAY } from './errors.mjs'
import { createHandbook } from './handbook.mjs'
import { HR_ADAPTERS } from './hr/index.mjs'
import { createInbox } from './inbox.mjs'
import { plainError } from './plainError.mjs'
import { isPayQuestion, namedColleague } from './rules.mjs'
import { createTrutoClient, TrutoApiError } from './truto.mjs'

// Google asks the person to allow only what is listed here: read-only Drive.
export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.readonly']

// The two apps HR connects. `role` says what the helpdesk reads from each.
export const APPS = [
  { key: 'hr', integration: 'bamboohr', label: 'BambooHR', description: 'Staff and time off' },
  { key: 'handbook', integration: 'googledrive', label: 'Google Drive', description: 'The handbook', scopes: DRIVE_SCOPES },
]

export const MAX_QUESTION_LENGTH = 2000
const DIRECTORY_TTL_MS = 5 * 60_000

// The host names the browser uses for the app on this computer.
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

export function hostName(header) {
  const value = String(header || '').trim().toLowerCase()
  if (value.startsWith('[')) return value.slice(0, value.indexOf(']') + 1)
  return value.split(':')[0]
}

export function allowedOrigins(ports) {
  const out = new Set()
  for (const port of ports) for (const host of ['127.0.0.1', 'localhost']) out.add(`http://${host}:${port}`)
  return out
}

const statusOf = (account) => (account.status === 'active' ? 'connected' : 'reconnect')
const AskBody = z.object({ employeeId: z.string().min(1).max(100), question: z.string().trim().min(1).max(MAX_QUESTION_LENGTH) })
const LinkBody = z.object({ integration: z.string().min(1), integrated_account_id: z.string().min(1).nullish() })

export function createApp({ config, fetchImpl = fetch, sleep, now = () => Date.now(), log = console.log, distDir, callTimeoutMs, anthropic, assistant }) {
  const appOfAccount = new Map()
  // Each Truto call is logged as its method, its path and its status: never
  // the query, a body, a name, a balance or a header.
  const truto = createTrutoClient({
    token: config.token,
    apiUrl: config.apiUrl,
    fetchImpl,
    sleep,
    log,
    timeoutMs: callTimeoutMs,
    onCall: ({ method, path, status }) => log(`truto ${method} ${path.replace(/^(\/proxy\/[^/]+|\/integrated-account)\/.+$/, '$1/:id')} ${status ?? 'no answer'}`),
  })
  const inbox = createInbox(config.dataFile, { now })
  const origins = allowedOrigins([config.port, ...(config.pagePorts || [])])
  const answerer =
    assistant ||
    (config.demo
      ? createCannedAssistant()
      : config.anthropicKey || anthropic
        ? createAssistant({ client: anthropic || new Anthropic({ apiKey: config.anthropicKey }) })
        : null)
  const app = new Hono()

  // Per account: the handbook's cache, and the staff directory for 5 minutes.
  const handbooks = new Map()
  const directories = new Map()

  app.use('/api/*', async (c, next) => {
    await next()
    log(`${c.req.method} ${c.req.path.replace(/^\/api\/accounts\/.+$/, '/api/accounts/:id')} ${c.res.status}`)
  })
  // /api answers only on this computer, so another web page cannot reach it
  // through a name that points here.
  app.use('/api/*', async (c, next) => {
    if (!LOCAL_HOSTS.has(hostName(c.req.header('host')))) {
      return c.json({ error: 'The helpdesk answers only on this computer (127.0.0.1 or localhost).', code: 'not_local' }, 403)
    }
    await next()
  })
  // A write from a web page must come from the helpdesk's own pages.
  app.use('/api/*', async (c, next) => {
    const origin = c.req.header('origin')
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && origin && !origins.has(origin)) {
      return c.json({ error: 'The helpdesk takes changes only from its own pages.', code: 'foreign_origin' }, 403)
    }
    await next()
  })

  app.onError((error, c) => {
    if (error instanceof AppError) {
      return c.json({ error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) }, error.status)
    }
    if (error instanceof TrutoApiError) {
      const label = appOfAccount.get(error.accountId) || null
      const plain = plainError(error, label)
      // A deleted account reads as "not connected", with the app's own sentence.
      if (plain.code === 'not_connected') {
        const sentence = label === 'Google Drive' ? SAY.handbookNotConnected : SAY.hrNotConnected
        return c.json({ ...plain, error: sentence }, 409)
      }
      return c.json({ ...plain, truto_status: error.status }, 502)
    }
    // Its message may hold someone's data, so it stays out of the log and the answer.
    log(`Unexpected error: ${error.name}`)
    const { details: _details, ...plain } = plainError(error)
    return c.json(plain, 500)
  })

  async function tenantAccounts() {
    const accounts = await truto.listAll('/integrated-account', { tenant_id: config.tenantId })
    for (const account of accounts) {
      appOfAccount.set(account.id, APPS.find((a) => a.integration === account.integration?.name)?.label || account.integration?.name || null)
    }
    return accounts
  }

  function accountsByApp(accounts) {
    const out = {}
    for (const a of APPS) {
      const all = accounts.filter((x) => x.integration?.name === a.integration)
      out[a.key] = all.find((x) => x.status === 'active') || all[0] || null
    }
    return out
  }

  async function connected() {
    const byApp = accountsByApp(await tenantAccounts())
    const hrAccount = byApp.hr
    const adapter = hrAccount && HR_ADAPTERS[hrAccount.integration.name]
    return {
      hr: hrAccount && adapter ? adapter.create({ truto, accountId: hrAccount.id }) : null,
      hrAccountId: hrAccount?.id || null,
      handbookAccountId: byApp.handbook?.id || null,
    }
  }

  function requireHr(c) {
    if (!c.hr) throw new AppError(409, SAY.hrNotConnected, 'not_connected')
    return c.hr
  }

  async function directory(c) {
    const kept = directories.get(c.hrAccountId)
    if (kept && now() - kept.at < DIRECTORY_TTL_MS) return kept.employees
    const employees = await requireHr(c).listEmployees()
    directories.set(c.hrAccountId, { at: now(), employees })
    return employees
  }

  function handbookFor(accountId) {
    if (!accountId) throw new AppError(409, SAY.handbookNotConnected, 'not_connected')
    if (!handbooks.has(accountId)) handbooks.set(accountId, createHandbook({ truto, accountId, folderId: config.handbookFolderId, now }))
    return handbooks.get(accountId)
  }

  async function readJson(c) {
    const text = await c.req.text()
    if (!text.trim()) return {}
    try {
      return JSON.parse(text)
    } catch {
      throw new AppError(400, 'The request body is not JSON.', 'bad_request')
    }
  }

  app.get('/api/accounts', async (c) => {
    const byApp = accountsByApp(await tenantAccounts())
    c.header('Cache-Control', 'no-store')
    return c.json({
      demo: config.demo === true,
      apps: APPS.map(({ scopes: _scopes, ...a }) => ({ ...a, account: byApp[a.key] ? { id: byApp[a.key].id, status: statusOf(byApp[a.key]) } : null })),
    })
  })

  // The people the demo can ask as: id, name and job title only.
  app.get('/api/employees', async (c) => {
    const employees = await directory(await connected())
    c.header('Cache-Control', 'no-store')
    return c.json({
      employees: employees.map(({ id, name, jobTitle }) => ({ id, name, jobTitle })).sort((a, b) => a.name.localeCompare(b.name)),
    })
  })

  app.post('/api/ask', bodyLimit({ maxSize: 20_000, onError: (c) => c.json({ error: 'The question is too long.', code: 'too_long' }, 413) }), async (c) => {
    const parsed = AskBody.safeParse(await readJson(c))
    if (!parsed.success) throw new AppError(400, `Write a question of at most ${MAX_QUESTION_LENGTH} characters.`, 'bad_request')
    const { employeeId, question } = parsed.data
    const conn = await connected()
    const hr = requireHr(conn)
    let employee
    try {
      employee = await hr.getEmployee(employeeId)
    } catch (error) {
      if (error instanceof TrutoApiError && error.status === 404 && error.remote) throw new AppError(404, SAY.unknownEmployee, 'unknown_employee')
      throw error
    }
    const toHr = (reason, summary = '') => inbox.add({ employeeId: employee.id, employeeName: employee.name, question, reason, summary })

    // 1. Pay: straight to HR. The AI never sees the question.
    if (isPayQuestion(question)) {
      await toHr(HR_REASONS.pay)
      return c.json({ answer: SAY.pay, source: null, sentToHr: true })
    }
    // 2. A colleague named: a clear no. When the directory can't be read the
    // check is skipped; the tools still read only the asker's records.
    let staff = null
    try {
      staff = await directory(conn)
    } catch {
      staff = null
    }
    if (namedColleague(question, staff, employee.id)) return c.json({ answer: SAY.otherEmployee, source: null, sentToHr: false })

    if (!answerer) throw new AppError(503, SAY.noKey, 'no_ai_key')
    const today = new Date(now()).toISOString().slice(0, 10)
    const result = await answerer.answer({
      question,
      employee,
      today,
      tools: {
        myTimeOff: () => hr.getMyTimeOff(employee.id, today),
        searchHandbook: (query) => handbookFor(conn.handbookAccountId).search(query),
        handToHr: (reason, summary) => toHr(reason, summary),
      },
    })
    return c.json(result)
  })

  app.get('/api/inbox', async (c) => {
    c.header('Cache-Control', 'no-store')
    const items = await inbox.list()
    return c.json({ items: items.map(({ id, at, employeeName, question, reason }) => ({ id, at, employeeName, question, reason })) })
  })

  // Link tokens are made here, with the API token; the page gets the link
  // token only to open Truto Link, and never shows, keeps or logs it.
  app.post('/api/link-token', async (c) => {
    const parsed = LinkBody.safeParse(await readJson(c))
    if (!parsed.success) throw new AppError(400, 'integration must name one of the helpdesk\'s apps.', 'bad_request')
    const chosen = APPS.find((a) => a.integration === parsed.data.integration)
    if (!chosen) throw new AppError(400, 'integration must name one of the helpdesk\'s apps.', 'bad_request')
    const scopes = chosen.scopes ? { scopes: chosen.scopes } : {}
    const given = parsed.data.integrated_account_id
    if (given) {
      const accounts = await tenantAccounts()
      if (!accounts.some((a) => a.id === given && a.integration?.name === chosen.integration)) {
        throw new AppError(404, 'That account is not one of your connections.', 'not_found')
      }
    }
    // A refusal here names the app being connected (no account to look up yet).
    try {
      const { link_token } = await truto.post('/link-token', given ? { integrated_account_id: given, ...scopes } : { tenant_id: config.tenantId, ...scopes })
      return c.json({ link_token })
    } catch (error) {
      if (!(error instanceof TrutoApiError)) throw error
      const plain = plainError(error, chosen.label)
      throw new AppError(502, plain.error, plain.code, plain.details)
    }
  })

  app.delete('/api/accounts/:id', async (c) => {
    const accountId = c.req.param('id')
    const accounts = await tenantAccounts()
    if (!accounts.some((a) => a.id === accountId)) throw new AppError(404, 'That account is not one of your connections.', 'not_found')
    try {
      await truto.delete(`/integrated-account/${encodeURIComponent(accountId)}`)
    } catch (error) {
      if (!(error instanceof TrutoApiError && error.status === 404)) throw error
    }
    handbooks.delete(accountId)
    directories.delete(accountId)
    return c.json({ disconnected: accountId })
  })

  // `npm run demo` only: Connect puts the sample account back, as the demo has
  // no real apps to sign in to. Anywhere else this answers 404.
  app.post('/api/demo/connect', async (c) => {
    if (config.demo !== true || typeof config.restoreDemoAccount !== 'function') throw new AppError(404, 'Not found', 'not_found')
    const body = await readJson(c)
    const chosen = APPS.find((a) => a.integration === body?.integration)
    if (!chosen) throw new AppError(400, 'integration must name one of the helpdesk\'s apps.', 'bad_request')
    await config.restoreDemoAccount(chosen.integration)
    return c.json({ connected: chosen.integration })
  })

  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))

  if (distDir && existsSync(distDir)) {
    const root = relative(process.cwd(), distDir) || '.'
    const index = readFileSync(`${distDir}/index.html`, 'utf8')
    app.use('/*', serveStatic({ root }))
    app.get('*', (c) => c.html(index))
  }

  return app
}
