// The teammate's server: the /api routes the pages call, the Slack listener,
// and the built pages. Only this server holds the Truto token and the
// Anthropic key; the pages never see either.
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { serveStatic } from '@hono/node-server/serve-static'
import { actionView, createActions } from './actions.mjs'
import { AiError, createBrain, createClaudeClient } from './brain.mjs'
import { createCannedBrain } from './canned.mjs'
import { AppError } from './errors.mjs'
import { createListener } from './listener.mjs'
import { plainError } from './plainError.mjs'
import { createStore } from './store.mjs'
import { slackPlain, titleOf } from './text.mjs'
import { MAX_TEXT, prepareWrite } from './tools.mjs'
import { createTrutoClient, TrutoApiError } from './truto.mjs'

// The apps the team connects. Jira or Linear is the issue tracker.
export const APPS = [
  { key: 'slack', integration: 'slack', label: 'Slack', description: 'Where people mention the teammate, and where it replies' },
  { key: 'jira', integration: 'jira', label: 'Jira', description: 'Issues: reads them, and files a bug after a confirm' },
  { key: 'linear', integration: 'linear', label: 'Linear', description: 'Issues, when the team uses Linear instead of Jira' },
  { key: 'drive', integration: 'googledrive', label: 'Google Drive', description: 'Docs: finds and reads them, never changes them' },
]

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])
const TS = /^\d{10}\.\d{6}$/
const ACCOUNTS_TTL_MS = 30_000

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

// `claudeClient` replaces the Anthropic client in the tests.
export function createApp({ config, fetchImpl = fetch, sleep, now = () => Date.now(), log = console.log, distDir, callTimeoutMs, claudeClient }) {
  const appOfAccount = new Map()
  const truto = createTrutoClient({ token: config.token, apiUrl: config.apiUrl, fetchImpl, sleep, log, timeoutMs: callTimeoutMs })
  const store = createStore(config.dataFile)
  const actions = createActions({ store, truto, now, log })
  const useClaude = !config.demo && Boolean(config.anthropicKey || claudeClient)
  const brain = useClaude
    ? createBrain({ client: claudeClient || createClaudeClient({ apiKey: config.anthropicKey }), model: config.model })
    : createCannedBrain()
  const origins = allowedOrigins([config.port, ...(config.pagePorts || [])])
  const app = new Hono()

  // Truto is the source of truth for the team's connected accounts. Read
  // again at most every 30 s, and at once after a connect or disconnect.
  let cached = null
  async function tenantAccounts({ fresh = false } = {}) {
    if (!fresh && cached && now() - cached.at < ACCOUNTS_TTL_MS) return cached.accounts
    const accounts = await truto.listAll('/integrated-account', { tenant_id: config.tenantId })
    for (const account of accounts) {
      appOfAccount.set(account.id, APPS.find((a) => a.integration === account.integration?.name)?.label || account.integration?.name || null)
    }
    cached = { at: now(), accounts }
    return accounts
  }
  const forgetAccounts = () => (cached = null)

  function accountsByApp(accounts) {
    const out = {}
    for (const a of APPS) {
      const all = accounts.filter((x) => x.integration?.name === a.integration)
      out[a.key] = all.find((x) => x.status === 'active') || all[0] || null
    }
    return out
  }
  const active = (account) => (account && statusOf(account) === 'connected' ? account : null)

  // Which tracker the teammate reads and files in: TRACKER when it is
  // connected, else Jira, else Linear (README, "Where bugs are filed").
  function trackerOf(byApp) {
    const jira = active(byApp.jira)
    const linear = active(byApp.linear)
    if (config.tracker === 'linear' && linear) return { app: 'linear', account: linear }
    if (config.tracker === 'jira' && jira) return { app: 'jira', account: jira }
    if (jira) return { app: 'jira', account: jira }
    if (linear) return { app: 'linear', account: linear }
    return null
  }

  const listener = createListener({
    config,
    truto,
    store,
    now,
    log,
    slackAccount: async () => active(accountsByApp(await tenantAccounts()).slack),
    answerMention,
  })

  async function contextFor(thread) {
    const byApp = accountsByApp(await tenantAccounts())
    return {
      truto,
      config,
      slack: active(byApp.slack),
      tracker: trackerOf(byApp),
      drive: active(byApp.drive),
      thread,
      users: listener.users(),
      botUserId: listener.botUserId(),
      channelName: listener.channelName,
    }
  }

  // One turn of a conversation, by the brain, with reads and writes logged.
  async function converse({ conversationId, text, ctx, where }) {
    const data = await store.load()
    const conversation = (data.conversations[conversationId] ||= { id: conversationId, messages: [], notes: [], updatedAt: now() })
    const hooks = {
      onRead: (read) => store.update((d) => actions.activity(d, { where, app: read.app, what: `Read ${read.what}`, result: 'read' })),
      saveWrite: async (name, input) => {
        const prepared = await prepareWrite(name, input, ctx)
        return actions.create({ ...prepared, where, conversationId })
      },
    }
    try {
      return await brain.respond({ conversation, text, ctx, hooks })
    } finally {
      await store.update(() => {})
    }
  }

  // A Slack mention: the brain answers, and the answer waits for a confirm
  // before it is posted in the thread.
  async function answerMention({ account, channel, channelName, threadTs, message, thread, users, botUserId }) {
    const where = `#${channelName}`
    const who = users[message.user] || message.user
    const text = message.text.replace(/<@[A-Z0-9]+>/g, ' ').replace(/\s+/g, ' ').trim()
    // The thread, named by its first words, so two replies waiting in one channel differ.
    const parent = thread?.find((m) => m.ts === threadTs) || (message.ts === threadTs ? message : null)
    const threadText = parent ? slackPlain(parent.text, { users, botUserId }) : listener.threads().find((t) => t.channel === channel && t.ts === threadTs)?.text
    const threadLabel = `Slack · #${channelName} thread${threadText ? ` "${titleOf(threadText, 50)}"` : ''}`
    const inReplyTo = { who, text: slackPlain(message.text, { users, botUserId }).slice(0, 500) }
    await store.update((d) => actions.activity(d, { where, app: 'Slack', what: `${who} asked: ${text.slice(0, 200)}`, result: 'read' }))
    const ctx = { ...(await contextFor({ channel, ts: threadTs })), threadMessages: thread }
    let result
    try {
      result = await converse({ conversationId: `slack:${channel}:${threadTs}`, text: text || 'Hello', ctx, where })
    } catch (error) {
      const sentence = error instanceof AiError ? error.message : plainError(error).error
      await store.update((d) => actions.activity(d, { where, app: 'Slack', what: `Couldn't answer ${who}`, result: 'failed', detail: sentence }))
      return
    }
    // Who confirms: the person who runs the teammate, on its Activity page.
    const waiting = result.actions.map((a) => `${config.publicUrl}/activity#${a.id}`)
    const reply = waiting.length
      ? `${result.text}\n\nWaiting for the person who runs the teammate to confirm: ${waiting.join(' ')}`
      : result.text
    await actions.create({
      kind: 'post_message',
      input: { text: reply.slice(0, MAX_TEXT) },
      target: { app: 'Slack', accountId: account.id, channel, threadTs, label: threadLabel, inReplyTo },
      where,
    })
  }

  // /api answers only on this computer, and takes writes only from its own pages.
  app.use('/api/*', async (c, next) => {
    if (!LOCAL_HOSTS.has(hostName(c.req.header('host')))) {
      return c.json({ error: 'The teammate answers only on this computer (127.0.0.1 or localhost).', code: 'not_local' }, 403)
    }
    const origin = c.req.header('origin')
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && origin && !origins.has(origin)) {
      return c.json({ error: 'The teammate takes changes only from its own pages.', code: 'foreign_origin' }, 403)
    }
    await next()
  })
  app.use('/api/*', bodyLimit({ maxSize: 100_000, onError: (c) => c.json({ error: 'The request is too large.', code: 'too_large' }, 413) }))

  app.onError((error, c) => {
    if (error instanceof AppError) {
      return c.json({ error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) }, error.status)
    }
    if (error instanceof AiError) return c.json({ error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) }, 502)
    if (error instanceof TrutoApiError) {
      log(`Truto error: ${error.message}`)
      return c.json({ ...plainError(error, appOfAccount.get(error.accountId)), truto_status: error.status }, 502)
    }
    log(`Unexpected error: ${error.stack || error.message}`)
    return c.json(plainError(error), 500)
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

  app.get('/api/accounts', async (c) => {
    const byApp = accountsByApp(await tenantAccounts({ fresh: true }))
    const tracker = trackerOf(byApp)
    c.header('Cache-Control', 'no-store')
    return c.json({
      demo: config.demo === true,
      brain: brain.kind,
      tracker: tracker ? APPS.find((a) => a.key === tracker.app).label : null,
      slack: listener.status(),
      apps: APPS.map((a) => ({ ...a, account: byApp[a.key] ? { id: byApp[a.key].id, status: statusOf(byApp[a.key]) } : null })),
    })
  })

  // The threads the listener saw last, for the Chat page. No new Slack call.
  app.get('/api/threads', (c) => {
    c.header('Cache-Control', 'no-store')
    return c.json({ threads: listener.threads(), slack: listener.status() })
  })

  app.post('/api/chat', async (c) => {
    const body = await readJson(c)
    const text = typeof body.text === 'string' ? body.text.trim() : ''
    if (!text) throw new AppError(400, 'Write a message first.', 'bad_request')
    if (text.length > MAX_TEXT) throw new AppError(400, `A message can have at most ${MAX_TEXT} characters.`, 'bad_request')
    let conversationId = body.conversation_id
    if (conversationId !== undefined && conversationId !== null && (typeof conversationId !== 'string' || !/^chat_[A-Za-z0-9_-]{8,40}$/.test(conversationId))) {
      throw new AppError(400, 'conversation_id is not one the teammate made.', 'bad_request')
    }
    conversationId ||= `chat_${randomBytes(9).toString('base64url')}`
    let thread = null
    if (body.thread !== undefined && body.thread !== null) {
      const { channel, ts } = body.thread || {}
      if (typeof channel !== 'string' || typeof ts !== 'string' || !TS.test(ts)) throw new AppError(400, 'thread must name a channel and a message.', 'bad_request')
      if (!listener.listensIn(channel)) throw new AppError(400, 'The teammate reads only threads in the channels it listens in.', 'bad_request')
      thread = { channel, ts }
    }
    const ctx = await contextFor(thread)
    if (!ctx.slack && !ctx.tracker && !ctx.drive) {
      throw new AppError(409, 'Connect Slack, Jira or Linear, or Google Drive on the Connections page first.', 'nothing_connected')
    }
    if (thread && !ctx.slack) throw new AppError(409, 'Connect Slack on the Connections page first.', 'not_connected')
    const result = await converse({ conversationId, text, ctx, where: 'Chat' })
    return c.json({ conversation_id: conversationId, text: result.text, reads: result.reads, actions: result.actions.map(actionView), brain: brain.kind })
  })

  app.get('/api/activity', async (c) => {
    const data = await store.load()
    c.header('Cache-Control', 'no-store')
    return c.json({ pending: (await actions.pending()).map(actionView), activity: data.activity.slice(0, 200) })
  })

  app.get('/api/actions/:id', async (c) => c.json({ action: actionView(await actions.get(c.req.param('id'))) }))

  // Confirm is the only way a write reaches an app.
  app.post('/api/actions/:id/confirm', async (c) => c.json({ action: actionView(await actions.confirm(c.req.param('id'))) }))
  app.post('/api/actions/:id/cancel', async (c) => c.json({ action: actionView(await actions.cancel(c.req.param('id'))) }))

  // "Start listening again" after the listener stopped (a plan limit, a sign-in).
  app.post('/api/listener/resume', async (c) => {
    listener.reset()
    await listener.poll()
    return c.json({ slack: listener.status() })
  })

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
    forgetAccounts()
    if (given) {
      const accounts = await tenantAccounts({ fresh: true })
      if (!accounts.some((a) => a.id === given)) throw new AppError(404, 'That account is not one of your connections.', 'not_found')
      const { link_token } = await truto.post('/link-token', { integrated_account_id: given })
      return c.json({ link_token })
    }
    const { link_token } = await truto.post('/link-token', { tenant_id: config.tenantId })
    return c.json({ link_token })
  })

  // Disconnect: deletes the account through Truto, cancels what waits to be
  // written to it, and forgets what the listener saw in it.
  app.delete('/api/accounts/:id', async (c) => {
    const accountId = c.req.param('id')
    const account = (await tenantAccounts({ fresh: true })).find((a) => a.id === accountId)
    if (!account) throw new AppError(404, 'That account is not one of your connections.', 'not_found')
    try {
      await truto.delete(`/integrated-account/${encodeURIComponent(accountId)}`)
    } catch (error) {
      if (!(error instanceof TrutoApiError && error.status === 404)) throw error
    }
    forgetAccounts()
    const cancelled = await actions.cancelForAccount(accountId)
    await store.update((data) => delete data.slack[accountId])
    if (account.integration?.name === 'slack') listener.reset()
    return c.json({ disconnected: accountId, cancelled })
  })

  // `npm run demo` only: Connect puts the sample account back. Anywhere else 404.
  app.post('/api/demo/connect', async (c) => {
    if (config.demo !== true || typeof config.restoreDemoAccount !== 'function') throw new AppError(404, 'Not found', 'not_found')
    const body = await readJson(c)
    const chosen = APPS.find((a) => a.integration === body.integration)
    if (!chosen) throw new AppError(400, 'integration must be one of the teammate\'s apps.', 'bad_request')
    await config.restoreDemoAccount(chosen.integration)
    forgetAccounts()
    if (chosen.key === 'slack') {
      listener.reset()
      await listener.poll()
    }
    return c.json({ connected: chosen.integration })
  })

  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))

  if (distDir && existsSync(distDir)) {
    const root = relative(process.cwd(), distDir) || '.'
    const index = readFileSync(`${distDir}/index.html`, 'utf8')
    app.use('/*', serveStatic({ root }))
    app.get('*', (c) => c.html(index))
  }

  return Object.assign(app, { listener, store })
}
