// The app's server: the /api routes the pages call, and the built pages.
// Only this server holds the Truto API token and the Anthropic API key.
// Nothing is posted to a help desk unless a person presses Approve and post.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { Hono } from 'hono'
import { serveStatic } from '@hono/node-server/serve-static'
import { createCannedDrafter, createClaudeDrafter, DraftError } from './drafter.mjs'
import { MAX_REPLY_LENGTH, pickArticles, ticketText } from './helpdesk.mjs'
import * as intercom from './intercom.mjs'
import { plainError } from './plainError.mjs'
import { createStore } from './store.mjs'
import { createTrutoClient, neverSent, TrutoApiError } from './truto.mjs'
import * as zendesk from './zendesk.mjs'

// The two help desks a team connects. Either one works alone.
export const APPS = [
  { key: 'zendesk', integration: 'zendesk', label: 'Zendesk', description: 'Tickets and Help Center articles', helpdesk: zendesk },
  { key: 'intercom', integration: 'intercom', label: 'Intercom', description: 'Conversations and Help Center articles', helpdesk: intercom },
]
const appByKey = (key) => APPS.find((a) => a.key === key)

// Drafts written in the background after each Refresh: the newest tickets
// first, three at a time. Older tickets are drafted when they are opened.
export const AUTO_DRAFTS = 50
export const DRAFTS_AT_ONCE = 3

export const NO_ARTICLES = 'Your help center has no articles yet, so every ticket needs a human.'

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
const sha = (text) => createHash('sha256').update(text).digest('hex')

// The reply a draft answers: the customer's newest message (or the newest
// message when the customer wrote none). A posted reply stays "posted" until
// the customer writes again.
const lastCustomerId = (messages) => {
  const customer = messages.filter((m) => m.author.role === 'customer')
  return (customer.at(-1) || messages.at(-1))?.id || null
}

export function createApp({
  config,
  fetchImpl = fetch,
  sleep,
  now = () => Date.now(),
  log = console.log,
  distDir,
  callTimeoutMs,
  drafter = config.drafter || (config.demo ? createCannedDrafter() : createClaudeDrafter({ apiKey: config.anthropicKey, model: config.model })),
  maxTickets,
  maxArticles,
  autoDrafts = config.autoDrafts ?? AUTO_DRAFTS,
}) {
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
  const limits = { ...(maxTickets ? { max: maxTickets } : {}) }
  const articleLimits = { ...(maxArticles ? { max: maxArticles } : {}) }

  // What the app read last: { sources: { zendesk, intercom }, problems, at }.
  // Each source is null when its help desk is not read.
  let snapshot = null
  let loading = null
  // Each ticket's messages, read when it is drafted or opened: key → detail.
  const details = new Map()
  const reading = new Map()
  // Each ticket's draft: key → { state: 'drafting' | 'ready' | 'error' | 'none', ... }.
  const drafts = new Map()
  const queue = []
  let running = 0
  let idleWaiters = []
  // Replies being posted now, by account and ticket: the lock against a double post.
  const posting = new Set()
  // The Intercom admin each account replies as: read once.
  const admins = new Map()
  // Zendesk users' names, read once each.
  const users = new Map()

  // /api answers only on this computer (127.0.0.1 or localhost), so another
  // web page cannot reach it through a name that points here.
  const localOnly = async (c, next) => {
    if (!LOCAL_HOSTS.has(hostName(c.req.header('host')))) {
      return c.json({ error: 'The app answers only on this computer (127.0.0.1 or localhost).', code: 'not_local' }, 403)
    }
    await next()
  }
  // A write from a web page must come from the app's own pages. A call with
  // no Origin (curl) is not a browser page and may go on.
  const sameOrigin = async (c, next) => {
    const origin = c.req.header('origin')
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && origin && !origins.has(origin)) {
      return c.json({ error: 'The app takes changes only from its own pages.', code: 'foreign_origin' }, 403)
    }
    await next()
  }
  app.use('/api/*', localOnly, sameOrigin)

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

  // Truto is the source of truth for the team's connected accounts.
  async function tenantAccounts() {
    const accounts = await truto.listAll('/integrated-account', { tenant_id: config.tenantId })
    for (const account of accounts) {
      appOfAccount.set(account.id, APPS.find((a) => a.integration === account.integration?.name)?.label || account.integration?.name || null)
    }
    return accounts
  }

  // The account of each help desk: an active one first.
  function accountsByApp(accounts) {
    const out = {}
    for (const a of APPS) {
      const all = accounts.filter((x) => x.integration?.name === a.integration)
      out[a.key] = all.find((x) => x.status === 'active') || all[0] || null
    }
    return out
  }

  // The articles are read apart from the tickets: without them every ticket
  // needs a human, but the tickets still show.
  function articlesProblem(a, error) {
    if (!(error instanceof TrutoApiError)) throw error
    log(`Could not read ${a.label} articles: ${error.message}`)
    // Zendesk without Help Center answers 404 on its articles.
    if (error.status === 404) return { code: 'no_help_center', error: NO_ARTICLES, details: error.message }
    if (error.status === 403) {
      return {
        code: 'articles_access',
        error: `The app can't read your ${a.label} help center articles. Reconnect ${a.label} and allow access to articles; until then every ticket needs a human.`,
        details: error.message,
      }
    }
    const plain = plainError(error, a.label)
    return { code: plain.code, error: `Couldn't read your ${a.label} help center articles, so every ticket needs a human for now. ${plain.error}`, details: plain.details }
  }

  async function readSource(a, account) {
    const [tickets, articles] = await Promise.all([
      a.helpdesk.readOpenTickets(truto, account.id, limits),
      a.helpdesk.readArticles(truto, account.id, articleLimits).catch((error) => ({ articles: [], capped: false, problem: articlesProblem(a, error) })),
    ])
    const problem = articles.problem || (articles.articles.length ? null : { code: 'no_articles', error: NO_ARTICLES })
    return {
      key: a.key,
      label: a.label,
      accountId: account.id,
      tickets: tickets.tickets,
      articles: articles.articles,
      articlesProblem: problem,
      capped: [...(tickets.capped ? [`${a.label} tickets`] : []), ...(articles.capped ? [`${a.label} articles`] : [])],
    }
  }

  // Reads every connected help desk again. One failing leaves the other
  // shown, with a sentence for the one that failed.
  async function refresh() {
    const byApp = accountsByApp(await tenantAccounts())
    counting = {}
    const sources = { zendesk: null, intercom: null }
    const problems = []
    try {
      await Promise.all(
        APPS.map(async (a) => {
          const account = byApp[a.key]
          if (!account) return
          if (statusOf(account) === 'reconnect') {
            return problems.push({ app: a.key, label: a.label, code: 'needs_reconnect', error: `Reconnect ${a.label} on the Connections page.` })
          }
          try {
            sources[a.key] = await readSource(a, account)
          } catch (error) {
            if (!(error instanceof TrutoApiError)) throw error
            // Truto refused the API token itself: every help desk fails the same way.
            if (error.status === 401 && !error.remote && !error.code) throw error
            log(`Could not read ${a.label}: ${error.message}`)
            problems.push({ app: a.key, label: a.label, ...plainError(error, a.label) })
          }
        })
      )
    } finally {
      const counted = Object.entries(counting).map(([label, n]) => `${label} ${n}`).join(', ')
      log(`Refresh: Truto calls by app: ${counted || 'none'}.`)
      counting = null
    }
    problems.sort((x, y) => APPS.findIndex((a) => a.key === x.app) - APPS.findIndex((a) => a.key === y.app))
    snapshot = { sources, problems, at: new Date(now()).toISOString() }
    await queueNewest()
    return snapshot
  }

  // One Refresh at a time: a second caller waits for the one running.
  function load({ fresh = false } = {}) {
    if (snapshot && !fresh && !loading) return Promise.resolve(snapshot)
    if (!loading) loading = refresh().finally(() => (loading = null))
    return loading
  }

  const allTickets = () =>
    APPS.flatMap((a) => (snapshot?.sources[a.key]?.tickets || []).map((t) => ({ ticket: t, source: snapshot.sources[a.key], def: a }))).sort((x, y) =>
      String(y.ticket.updatedAt || '').localeCompare(String(x.ticket.updatedAt || ''))
    )

  function findTicket(appKey, id) {
    const def = appByKey(appKey)
    if (!def) throw new AppError(404, 'That help desk is not one the app reads.', 'not_found')
    const source = snapshot?.sources[def.key]
    if (!source) throw new AppError(409, `Connect ${def.label} on the Connections page, then press Refresh.`, 'not_connected')
    const ticket = source.tickets.find((t) => t.id === id)
    if (!ticket) throw new AppError(404, 'That ticket isn\'t open any more, or the app hasn\'t read it yet. Press Refresh.', 'not_found')
    return { def, source, ticket }
  }

  // The ticket's messages: read again when the ticket changed since.
  function readDetail(def, source, ticket) {
    const key = ticket.key
    const known = details.get(key)
    if (known && known.updatedAt === ticket.updatedAt && known.accountId === source.accountId) return Promise.resolve(known)
    if (!reading.has(key)) {
      reading.set(
        key,
        def.helpdesk
          .readConversation(truto, source.accountId, ticket, { users })
          .then(({ messages, customer }) => {
            const detail = { accountId: source.accountId, updatedAt: ticket.updatedAt, messages, customer, lastCustomerId: lastCustomerId(messages) }
            details.set(key, detail)
            return detail
          })
          .finally(() => reading.delete(key))
      )
    }
    return reading.get(key)
  }

  // ---- Drafting -------------------------------------------------------------

  async function writeDraft(def, source, ticket) {
    const detail = await readDetail(def, source, ticket)
    const basedOn = detail.lastCustomerId
    // While drafting, the record holds the draft from before in `previous`.
    const current = drafts.get(ticket.key)
    const old = current?.state === 'drafting' ? current.previous : current
    // The customer wrote nothing new since the last draft: keep it.
    if (old && old.state === 'ready' && old.basedOn === basedOn && !old.redo) return { ...old, updatedAt: ticket.updatedAt }
    const base = { basedOn, updatedAt: ticket.updatedAt, at: new Date(now()).toISOString() }
    if (!source.articles.length) {
      return { ...base, state: 'none', needsHuman: true, reasons: [source.articlesProblem?.error || NO_ARTICLES] }
    }
    const customer = detail.customer || ticket.customer
    const picked = pickArticles(source.articles, ticketText(ticket, detail.messages))
    if (!picked.length) {
      return { ...base, state: 'none', needsHuman: true, reasons: ['No help article matches this ticket.'] }
    }
    let answer
    try {
      answer = await drafter.draft({ ticket, customer, messages: detail.messages, articles: picked })
    } catch (error) {
      if (!(error instanceof DraftError)) throw error
      log(`Could not draft ${def.label} ticket ${ticket.id}: ${error.code}`)
      return { ...base, state: 'error', code: error.code, error: error.message, details: error.details, needsHuman: true, reasons: [error.message] }
    }
    // Only articles the app sent count as sources: an id Claude made up is dropped.
    const sent = new Map(picked.map((a) => [a.id, a]))
    const sources = [...new Set(answer.citedIds)].filter((id) => sent.has(id)).map((id) => ({ id, title: sent.get(id).title, url: sent.get(id).url }))
    const reasons = []
    if (!answer.reply) reasons.push('No help article answers this question.')
    else if (!sources.length) reasons.push('No help article the app sent backs this draft.')
    if (answer.confidence === 'low' && answer.reply) reasons.push('Claude isn\'t sure about this reply.')
    if (answer.tone === 'angry') reasons.push('The customer sounds angry.')
    return {
      ...base,
      state: 'ready',
      reply: answer.reply,
      sources,
      confidence: answer.confidence,
      tone: answer.tone,
      reason: answer.reason,
      needsHuman: reasons.length > 0,
      reasons,
    }
  }

  function settleIdle() {
    if (running || queue.length) return
    const waiters = idleWaiters
    idleWaiters = []
    for (const resolve of waiters) resolve()
  }

  function pump() {
    while (running < DRAFTS_AT_ONCE && queue.length) {
      const key = queue.shift()
      const found = allTickets().find((x) => x.ticket.key === key)
      if (!found) {
        drafts.delete(key)
        continue
      }
      running++
      const { def, source, ticket } = found
      writeDraft(def, source, ticket)
        .then((record) => drafts.set(key, record))
        .catch((error) => {
          log(`Could not draft ${def.label} ticket ${ticket.id}: ${error.message}`)
          const plain = error instanceof TrutoApiError ? plainError(error, def.label) : plainError(error)
          drafts.set(key, { state: 'error', code: plain.code, error: plain.error, details: plain.details, needsHuman: true, reasons: [plain.error], updatedAt: ticket.updatedAt })
        })
        .finally(() => {
          running--
          pump()
          settleIdle()
        })
    }
    settleIdle()
  }

  function enqueue(key, { front = false } = {}) {
    if (drafts.get(key)?.state === 'drafting') {
      if (front && queue.includes(key)) {
        queue.splice(queue.indexOf(key), 1)
        queue.unshift(key)
      }
      return
    }
    const old = drafts.get(key)
    drafts.set(key, { ...(old || {}), state: 'drafting', previous: old?.state === 'drafting' ? old.previous : old })
    if (front) queue.unshift(key)
    else queue.push(key)
    pump()
  }

  // After a Refresh: draft the newest tickets that have no draft for what they
  // say now. Posted and handed tickets wait until they are opened.
  async function queueNewest() {
    const keys = new Set(allTickets().map((x) => x.ticket.key))
    for (const key of [...drafts.keys()]) if (!keys.has(key)) drafts.delete(key)
    for (const key of [...details.keys()]) if (!keys.has(key)) details.delete(key)
    let n = 0
    for (const { ticket, source } of allTickets()) {
      if (n >= autoDrafts) break
      n++
      const marks = await store.all(source.accountId)
      if (marks.posts[ticket.id] || marks.handed[ticket.id]) continue
      const record = drafts.get(ticket.key)
      if (record && record.state !== 'error' && record.updatedAt === ticket.updatedAt) continue
      enqueue(ticket.key)
    }
  }

  // ---- Views -----------------------------------------------------------------

  // A posted reply counts until the customer writes again.
  function postView(post, detail) {
    if (!post) return null
    const current = !detail || detail.lastCustomerId === post.lastCustomerId
    if (!current && post.state === 'posted') return null
    return { state: post.state === 'posting' ? 'unconfirmed' : post.state, isPublic: post.isPublic, at: post.at, text: post.text ?? null }
  }

  function draftView(record) {
    if (!record) return { state: 'not_drafted', needsHuman: false, reasons: [] }
    const shown = record.state === 'drafting' ? { ...(record.previous || {}), state: 'drafting' } : record
    return {
      state: shown.state,
      reply: shown.reply ?? null,
      sources: shown.sources || [],
      confidence: shown.confidence || null,
      tone: shown.tone || null,
      reason: shown.reason || null,
      needsHuman: Boolean(shown.needsHuman),
      reasons: shown.reasons || [],
      code: shown.code || null,
      error: shown.error || null,
      details: shown.details || null,
    }
  }

  async function row({ ticket, source, def }) {
    const marks = await store.all(source.accountId)
    const detail = details.get(ticket.key)
    const post = postView(marks.posts[ticket.id], detail)
    const handed = marks.handed[ticket.id] || null
    const draft = draftView(drafts.get(ticket.key))
    const status = post?.state === 'posted' ? 'posted' : post ? 'unconfirmed' : handed ? 'handed' : draft.state === 'drafting' ? 'drafting' : draft.state === 'not_drafted' ? 'not_drafted' : draft.state === 'error' ? 'error' : draft.needsHuman ? 'needs_human' : 'ready'
    return {
      key: ticket.key,
      app: def.key,
      appLabel: def.label,
      id: ticket.id,
      subject: ticket.subject,
      customer: detail?.customer || ticket.customer,
      preview: ticket.preview,
      status: ticket.status,
      updatedAt: ticket.updatedAt,
      state: status,
      confidence: draft.confidence,
      reasons: draft.reasons,
    }
  }

  function meta() {
    const s = snapshot.sources
    return {
      refreshedAt: snapshot.at,
      problems: snapshot.problems,
      capped: APPS.flatMap((a) => s[a.key]?.capped || []),
      connected: Object.fromEntries(APPS.map((a) => [a.key, Boolean(s[a.key])])),
      articles: Object.fromEntries(APPS.map((a) => [a.key, s[a.key] ? { count: s[a.key].articles.length, problem: s[a.key].articlesProblem } : null])),
      drafting: queue.length + running,
    }
  }

  // ---- Routes ----------------------------------------------------------------

  app.get('/api/accounts', async (c) => {
    const byApp = accountsByApp(await tenantAccounts())
    c.header('Cache-Control', 'no-store')
    return c.json({
      demo: config.demo === true,
      apps: APPS.map((a) => ({
        key: a.key,
        integration: a.integration,
        label: a.label,
        description: a.description,
        account: byApp[a.key] ? { id: byApp[a.key].id, status: statusOf(byApp[a.key]) } : null,
      })),
    })
  })

  app.post('/api/refresh', async (c) => {
    await load({ fresh: true })
    return c.json(meta())
  })

  app.get('/api/inbox', async (c) => {
    await load()
    c.header('Cache-Control', 'no-store')
    return c.json({ ...meta(), tickets: await Promise.all(allTickets().map(row)) })
  })

  app.get('/api/tickets/:app/:id', async (c) => {
    await load()
    const found = findTicket(c.req.param('app'), c.req.param('id'))
    const { def, source, ticket } = found
    const detail = await readDetail(def, source, ticket)
    const record = drafts.get(ticket.key)
    const stale = !record || record.state === 'error' || (record.state !== 'drafting' && record.basedOn !== detail.lastCustomerId)
    if (stale) enqueue(ticket.key, { front: true })
    const marks = await store.all(source.accountId)
    c.header('Cache-Control', 'no-store')
    return c.json({
      ...(await row(found)),
      customer: detail.customer || ticket.customer,
      messages: detail.messages,
      draft: draftView(drafts.get(ticket.key)),
      post: postView(marks.posts[ticket.id], detail),
      handed: marks.handed[ticket.id] || null,
      articlesProblem: source.articlesProblem,
      demo: config.demo === true,
    })
  })

  // Draft again: Claude writes a new draft for the ticket.
  app.post('/api/tickets/:app/:id/draft', async (c) => {
    await load()
    const { ticket } = findTicket(c.req.param('app'), c.req.param('id'))
    const record = drafts.get(ticket.key)
    if (record && record.state !== 'drafting') drafts.set(ticket.key, { ...record, redo: true })
    enqueue(ticket.key, { front: true })
    return c.json({ draft: draftView(drafts.get(ticket.key)) })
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

  // Approve and post: the reply, as the person approved it, goes to the help
  // desk once. The lock and the saved state refuse a second post of the same
  // reply, while it is posting and after it is posted.
  app.post('/api/tickets/:app/:id/post', async (c) => {
    const body = await readJson(c)
    const text = typeof body.text === 'string' ? body.text.trim() : ''
    if (!text) throw new AppError(400, 'Write the reply first.', 'bad_request')
    if (text.length > MAX_REPLY_LENGTH) throw new AppError(400, `A reply can have at most ${MAX_REPLY_LENGTH.toLocaleString('en-US')} characters.`, 'bad_request')
    if (body.public !== undefined && typeof body.public !== 'boolean') throw new AppError(400, 'public must be true or false.', 'bad_request')
    const isPublic = body.public === true
    await load()
    const { def, source, ticket } = findTicket(c.req.param('app'), c.req.param('id'))
    const lock = `${source.accountId}:${ticket.id}`
    // Taken before the first await below, so a second click waits for nothing and is refused.
    if (posting.has(lock)) throw new AppError(409, 'This reply is being posted. Wait a moment.', 'posting')
    posting.add(lock)
    try {
      const detail = await readDetail(def, source, ticket)
      const last = detail.lastCustomerId
      const before = await store.post(source.accountId, ticket.id)
      if (before && (before.state === 'posting' || before.state === 'unconfirmed') && body.checked !== true) {
        throw new AppError(
          409,
          `The app couldn't confirm the last reply reached ${def.label}. Look at the ticket in ${def.label}, and post again only if the reply isn't there.`,
          'unconfirmed'
        )
      }
      // Each reply posted since the customer last wrote, by its text and where
      // it went: the same reply is refused, the note's text as a public reply is not.
      const hash = sha(text)
      // (A post saved before this list existed counts as this text, where it went.)
      const sent = before?.lastCustomerId !== last ? [] : before.sent || (before.state === 'posted' ? [{ hash, isPublic: before.isPublic }] : [])
      if (sent.some((s) => s.hash === hash && s.isPublic === isPublic)) throw new AppError(409, 'This reply is already posted.', 'already_posted')
      const key = `ai-support-${sha(`${ticket.id}|${last}|${isPublic ? 'public' : 'note'}|${hash}`).slice(0, 40)}`
      const record = { lastCustomerId: last, isPublic, text, sent, at: new Date(now()).toISOString() }
      await store.setPost(source.accountId, ticket.id, { ...record, state: 'posting' })
      if (config.demo === true) {
        // `npm run demo` never sends anything: the reply is marked posted here only.
        log(`Demo: marked ${def.label} ticket ${ticket.id} posted; nothing was sent.`)
      } else {
        try {
          let adminId
          if (def.key === 'intercom') {
            if (!admins.has(source.accountId)) admins.set(source.accountId, await intercom.readAdminId(truto, source.accountId))
            adminId = admins.get(source.accountId)
            if (!adminId) throw new AppError(409, 'Intercom didn\'t say which admin the app is signed in as, so it can\'t post. Reconnect Intercom on the Connections page.', 'no_admin')
          }
          await def.helpdesk.postReply(truto, source.accountId, ticket.id, { text, isPublic, adminId }, key)
        } catch (error) {
          if (error instanceof TrutoApiError && error.network && !neverSent(error.cause)) {
            await store.setPost(source.accountId, ticket.id, { ...record, state: 'unconfirmed' })
            throw new AppError(
              502,
              `Couldn't confirm the reply reached ${def.label}. Look at the ticket in ${def.label} before you post again.`,
              'unconfirmed',
              error.message
            )
          }
          await store.setPost(source.accountId, ticket.id, before)
          if (error instanceof TrutoApiError) {
            const plain = plainError(error, def.label)
            throw new AppError(502, `Couldn't post to ${def.label}. ${plain.error}`, plain.code, plain.details)
          }
          throw error
        }
      }
      await store.setPost(source.accountId, ticket.id, { ...record, sent: [...sent, { hash, isPublic }], state: 'posted' })
      await store.setHanded(source.accountId, ticket.id, null)
      log(`Posted ${isPublic ? 'a public reply' : 'an internal note'} on ${def.label} ticket ${ticket.id}.`)
      return c.json({ post: { state: 'posted', isPublic, at: record.at, text } })
    } finally {
      posting.delete(lock)
    }
  })

  // Hand to human: the app stops drafting for the ticket. Kept in the app only.
  app.post('/api/tickets/:app/:id/hand', async (c) => {
    const body = await readJson(c)
    await load()
    const { def, source, ticket } = findTicket(c.req.param('app'), c.req.param('id'))
    if (body.handed === false) {
      await store.setHanded(source.accountId, ticket.id, null)
      return c.json({ handed: null })
    }
    const detail = await readDetail(def, source, ticket)
    const handed = { lastCustomerId: detail.lastCustomerId, at: new Date(now()).toISOString() }
    await store.setHanded(source.accountId, ticket.id, handed)
    return c.json({ handed })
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
    c.header('Cache-Control', 'no-store')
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
    admins.delete(accountId)
    for (const key of [...users.keys()]) if (key.startsWith(`${accountId}:`)) users.delete(key)
    const gone = APPS.find((a) => a.integration === account.integration?.name)
    if (snapshot && gone && snapshot.sources[gone.key]?.accountId === accountId) {
      for (const t of snapshot.sources[gone.key].tickets) {
        drafts.delete(t.key)
        details.delete(t.key)
      }
      snapshot.sources[gone.key] = null
      snapshot.problems = snapshot.problems.filter((p) => p.app !== gone.key)
    }
    return c.json({ disconnected: accountId })
  })

  // `npm run demo` only: Connect puts the sample account back, as the demo has
  // no real help desk to sign in to. Anywhere else this answers 404.
  app.post('/api/demo/connect', async (c) => {
    if (config.demo !== true || typeof config.restoreDemoAccount !== 'function') throw new AppError(404, 'Not found', 'not_found')
    const body = await readJson(c)
    const chosen = APPS.find((a) => a.integration === body.integration)
    if (!chosen) throw new AppError(400, 'integration must be zendesk or intercom.', 'bad_request')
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

  // For the tests: resolves once no draft is waiting or being written.
  app.draftsIdle = () => new Promise((resolve) => {
    idleWaiters.push(resolve)
    settleIdle()
  })

  return app
}
