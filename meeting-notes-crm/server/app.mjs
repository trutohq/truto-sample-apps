// The app's server: the /api routes the pages call, and the built pages.
// Only this server holds the Truto API token and the Anthropic key.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { serveStatic } from '@hono/node-server/serve-static'
import { AiError, MAX_TRANSCRIPT_CHARS, checkTranscript, createAi } from './ai.mjs'
import { applyChanges } from './apply.mjs'
import { readMeetings } from './calendar.mjs'
import { createCrm } from './crm/index.mjs'
import { DEMO_TRANSCRIPTS } from './demoTranscripts.mjs'
import { NO_DEAL, matchMeeting } from './matching.mjs'
import { plainError } from './plainError.mjs'
import { buildProposal } from './proposals.mjs'
import { createStore } from './store.mjs'
import { createTrutoClient, neverSent, TrutoApiError } from './truto.mjs'

// The apps the user connects. A meeting is matched in the first CRM connected.
export const APPS = [
  { key: 'calendar', integration: 'googlecalendar', label: 'Google Calendar', description: 'Which meetings happened, and who was there', kind: 'calendar' },
  { key: 'hubspot', integration: 'hubspot', label: 'HubSpot', description: 'Deals and contacts', kind: 'crm' },
  { key: 'salesforce', integration: 'salesforce', label: 'Salesforce', description: 'Opportunities and contacts', kind: 'crm' },
]
const CRMS = APPS.filter((a) => a.kind === 'crm')

// A transcript of 200,000 characters is about 200 KB, or 800 KB in the worst case of UTF-8.
const MAX_BODY = 1_000_000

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
const day = (ms) => new Date(ms).toISOString().slice(0, 10)

export function createApp({ config, fetchImpl = fetch, sleep, now = () => Date.now(), log = console.log, distDir, callTimeoutMs }) {
  const appOfAccount = new Map()
  const truto = createTrutoClient({ token: config.token, apiUrl: config.apiUrl, fetchImpl, sleep, log, timeoutMs: callTimeoutMs })
  const ai = createAi(config)
  const store = createStore(config.dataFile)
  const origins = allowedOrigins([config.port, ...(config.pagePorts || [])])
  const app = new Hono()

  // /api answers only on this computer (127.0.0.1 or localhost), so another
  // web page cannot reach it through a name that points here.
  const localOnly = async (c, next) => {
    if (!LOCAL_HOSTS.has(hostName(c.req.header('host')))) {
      return c.json({ error: 'The app answers only on this computer (127.0.0.1 or localhost).', code: 'not_local' }, 403)
    }
    await next()
  }
  // A write from a web page must come from the app's own pages.
  const sameOrigin = async (c, next) => {
    const origin = c.req.header('origin')
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && origin && !origins.has(origin)) {
      return c.json({ error: 'The app takes changes only from its own pages.', code: 'foreign_origin' }, 403)
    }
    await next()
  }
  app.use('/api/*', localOnly, sameOrigin)
  app.use('/api/*', bodyLimit({ maxSize: MAX_BODY, onError: (c) => c.json({ error: `This transcript is too long. The limit is ${MAX_TRANSCRIPT_CHARS.toLocaleString('en-US')} characters.`, code: 'too_large' }, 413) }))

  app.onError((error, c) => {
    if (error instanceof AppError) {
      return c.json({ error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) }, error.status)
    }
    if (error instanceof AiError) {
      log(`Claude error: ${error.code}${error.details ? ` (${error.details})` : ''}`)
      const status = error.code.startsWith('transcript_') ? 400 : error.code === 'no_key' ? 409 : 502
      return c.json({ error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) }, status)
    }
    if (error instanceof TrutoApiError) {
      log(`Truto error: ${error.message}`)
      return c.json({ ...plainError(error, appOfAccount.get(error.accountId)), truto_status: error.status }, 502)
    }
    log(`Unexpected error: ${error.stack || error.message}`)
    return c.json(plainError(error), 500)
  })

  // Truto is the source of truth for the user's connected accounts.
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

  // What the app read last: { calendar, crm, problems }. calendar and crm are
  // null when not connected or not readable; problems say why, one sentence each.
  let snapshot = null
  let loading = null

  async function readCrm(appInfo, account) {
    const crm = createCrm(truto, appInfo.integration, account.id)
    const [deals, contacts, pipelines] = await Promise.all([crm.readDeals(), crm.readContacts(), crm.readStages()])
    const closedStages = new Set(pipelines.flatMap((p) => p.stages.filter((s) => s.isClosed).map((s) => s.id)))
    return { accountId: account.id, app: appInfo.key, label: appInfo.label, adapter: crm, deals: deals.deals, contacts: contacts.contacts, pipelines, closedStages }
  }

  async function refresh() {
    const byApp = accountsByApp(await tenantAccounts())
    const problems = []
    const out = { calendar: null, crm: null, problems }
    const failed = (a, error) => {
      if (!(error instanceof TrutoApiError)) throw error
      // Truto refused the API token itself: every app fails the same way.
      if (error.status === 401 && !error.remote && error.code !== 'integrated_account_needs_reauth') throw error
      log(`Could not read ${a.label}: ${error.message}`)
      problems.push({ app: a.key, label: a.label, ...plainError(error, a.label) })
    }
    const calendarApp = APPS[0]
    const calendar = byApp.calendar
    const crmApp = CRMS.find((a) => byApp[a.key] && statusOf(byApp[a.key]) === 'connected') || CRMS.find((a) => byApp[a.key])
    const crmAccount = crmApp ? byApp[crmApp.key] : null
    await Promise.all([
      (async () => {
        if (!calendar) {
          const error = crmAccount ? 'Connect Google Calendar to see your meetings.' : 'Connect Google Calendar and a CRM to see your meetings.'
          return problems.push({ app: 'calendar', label: calendarApp.label, code: 'not_connected', error })
        }
        if (statusOf(calendar) === 'reconnect') return problems.push({ app: 'calendar', label: calendarApp.label, code: 'needs_reconnect', error: 'Reconnect Google Calendar on the Connections page.' })
        try {
          const read = await readMeetings(truto, calendar.id, { now: now() })
          out.calendar = { accountId: calendar.id, ...read }
        } catch (error) {
          failed(calendarApp, error)
        }
      })(),
      (async () => {
        // With no calendar either, the calendar's sentence names both: one notice.
        if (!crmAccount && !calendar) return
        if (!crmAccount) return problems.push({ app: 'crm', label: 'CRM', code: 'not_connected', error: 'Connect HubSpot or Salesforce to match meetings to deals.' })
        if (statusOf(crmAccount) === 'reconnect') return problems.push({ app: crmApp.key, label: crmApp.label, code: 'needs_reconnect', error: `Reconnect ${crmApp.label} on the Connections page.` })
        try {
          out.crm = await readCrm(crmApp, crmAccount)
        } catch (error) {
          failed(crmApp, error)
        }
      })(),
    ])
    snapshot = out
    return snapshot
  }

  // One read at a time: a second caller waits for the one running.
  function load({ fresh = false } = {}) {
    if (snapshot && !fresh && !loading) return Promise.resolve(snapshot)
    if (!loading) loading = refresh().finally(() => (loading = null))
    return loading
  }

  const meetingKey = (s, id) => `${s.calendar.accountId}:${id}`
  const dealView = (crm, deal) => {
    if (!deal) return null
    const pipeline = crm.pipelines.find((p) => p.id === deal.pipeline)
    return {
      id: deal.id,
      name: deal.name,
      stage: deal.stage,
      stageLabel: pipeline?.stages.find((s) => s.id === deal.stage)?.label || deal.stage,
      amount: deal.amount,
      closeDate: deal.closeDate,
      nextStep: deal.nextStep,
      accountName: deal.accountName,
    }
  }

  // The deal of a meeting: the one the user picked, if it is a deal of the
  // CRM connected now; otherwise the best match.
  async function dealOf(s, meeting) {
    if (!s.crm) return { deal: null, matchedBy: null, otherDealIds: [] }
    const pick = await store.get('picks', meetingKey(s, meeting.id))
    if (pick && pick.crmAccountId === s.crm.accountId) {
      const deal = s.crm.deals.find((d) => d.id === pick.dealId)
      if (deal) return { deal, matchedBy: 'picked', otherDealIds: [] }
    }
    const match = matchMeeting(meeting, s.crm)
    return { deal: s.crm.deals.find((d) => d.id === match.dealId) || null, matchedBy: match.matchedBy, otherDealIds: match.otherDealIds }
  }

  // The stored proposal, when it is for this CRM account and this deal.
  async function proposalOf(s, meeting, deal) {
    const p = await store.get('proposals', meetingKey(s, meeting.id))
    if (!p) return null
    if (!s.crm) return p.dealId ? null : p
    if (p.crmAccountId !== s.crm.accountId) return null
    if (p.dealId && p.dealId !== deal?.id) return null
    return p
  }

  function statusText(transcript, proposal) {
    if (proposal && Object.keys(proposal.applied || {}).length) return 'Changes applied'
    if (proposal) return 'Summary ready'
    if (transcript) return 'Transcript added'
    return 'No transcript'
  }

  function meta(s) {
    return { problems: s.problems, connected: { calendar: Boolean(s.calendar), crm: s.crm ? s.crm.label : null }, capped: Boolean(s.calendar?.capped) }
  }

  async function requireMeeting(c, { fresh = false } = {}) {
    const s = await load({ fresh })
    if (!s.calendar) {
      const problem = s.problems.find((p) => p.app === 'calendar')
      throw new AppError(409, problem?.error || 'Connect Google Calendar and a CRM to see your meetings.', problem?.code || 'not_connected', problem?.details)
    }
    const meeting = s.calendar.meetings.find((m) => m.id === c.req.param('id'))
    if (!meeting) throw new AppError(404, 'This meeting is not in the past 7 days of your calendar.', 'not_found')
    return { s, meeting, key: meetingKey(s, meeting.id) }
  }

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
    const byApp = accountsByApp(await tenantAccounts())
    // The CRM the app reads and writes: the same rule as refresh().
    const crmInUse = CRMS.find((a) => byApp[a.key] && statusOf(byApp[a.key]) === 'connected') || CRMS.find((a) => byApp[a.key])
    c.header('Cache-Control', 'no-store')
    return c.json({
      demo: config.demo === true,
      aiReady: ai.hasKey(),
      crmInUse: crmInUse ? crmInUse.key : null,
      apps: APPS.map(({ key, integration, label, description }) => ({
        key,
        integration,
        label,
        description,
        account: byApp[key] ? { id: byApp[key].id, status: statusOf(byApp[key]) } : null,
      })),
    })
  })

  app.get('/api/meetings', async (c) => {
    const s = await load({ fresh: true })
    const meetings = []
    for (const m of s.calendar?.meetings || []) {
      const { deal } = await dealOf(s, m)
      const key = meetingKey(s, m.id)
      const transcript = await store.get('transcripts', key)
      const proposal = await proposalOf(s, m, deal)
      meetings.push({
        id: m.id,
        title: m.title,
        start: m.start,
        people: m.external.map((a) => a.name || a.email),
        deal: deal ? { id: deal.id, name: deal.name } : null,
        status: statusText(transcript, proposal),
      })
    }
    c.header('Cache-Control', 'no-store')
    return c.json({ ...meta(s), meetings })
  })

  async function meetingView(s, meeting) {
    const key = meetingKey(s, meeting.id)
    const { deal, matchedBy, otherDealIds } = await dealOf(s, meeting)
    const transcript = await store.get('transcripts', key)
    const proposal = await proposalOf(s, meeting, deal)
    return {
      ...meta(s),
      aiReady: ai.hasKey(),
      meeting: { id: meeting.id, title: meeting.title, start: meeting.start, end: meeting.end, attendees: meeting.attendees },
      crm: s.crm ? { label: s.crm.label, contactsOnDeal: s.crm.adapter.contactsOnDeal } : null,
      deal: dealView(s.crm, deal),
      matchedBy,
      noDeal: s.crm && !deal ? NO_DEAL : null,
      otherDeals: otherDealIds.map((id) => s.crm.deals.find((d) => d.id === id)).filter(Boolean).map((d) => ({ id: d.id, name: d.name })),
      deals: (s.crm?.deals || []).map((d) => ({ id: d.id, name: d.name })).sort((a, b) => a.name.localeCompare(b.name)),
      transcript: transcript ? { text: transcript.text, source: transcript.source, name: transcript.name || null, savedAt: transcript.savedAt } : null,
      proposal: proposal
        ? {
            id: proposal.id,
            createdAt: proposal.createdAt,
            summary: proposal.summary,
            nextSteps: proposal.nextSteps,
            risks: proposal.risks,
            hasDeal: Boolean(proposal.dealId),
            changes: proposal.changes.map((ch) => ({ ...ch, applied: Boolean(proposal.applied?.[ch.id]) })),
            dropped: proposal.dropped,
          }
        : null,
    }
  }

  app.get('/api/meetings/:id', async (c) => {
    const { s, meeting } = await requireMeeting(c)
    c.header('Cache-Control', 'no-store')
    return c.json(await meetingView(s, meeting))
  })

  // Save a pasted, uploaded or demo transcript. A new transcript drops the
  // summary written from the old one.
  app.put('/api/meetings/:id/transcript', async (c) => {
    const body = await readJson(c)
    const { s, meeting, key } = await requireMeeting(c)
    const source = ['paste', 'upload', 'demo'].includes(body.source) ? body.source : 'paste'
    const text = checkTranscript(typeof body.text === 'string' ? body.text.replace(/\r\n/g, '\n') : '')
    const name = typeof body.name === 'string' ? body.name.slice(0, 200) : null
    await store.set('transcripts', key, { text, source, name, savedAt: new Date(now()).toISOString() })
    await store.set('proposals', key, null)
    return c.json(await meetingView(s, meeting))
  })

  // Pick the deal of a meeting: only a deal of the CRM connected now.
  app.put('/api/meetings/:id/deal', async (c) => {
    const { dealId } = await readJson(c)
    const { s, meeting, key } = await requireMeeting(c)
    if (!s.crm) throw new AppError(409, 'Connect HubSpot or Salesforce to match meetings to deals.', 'not_connected')
    if (typeof dealId !== 'string' || !s.crm.deals.some((d) => d.id === dealId)) {
      throw new AppError(400, `That deal is not in ${s.crm.label}. Pick one from the list.`, 'bad_deal')
    }
    await store.set('picks', key, { dealId, crmAccountId: s.crm.accountId })
    return c.json(await meetingView(s, meeting))
  })

  // "Write summary": Claude reads the transcript; the server checks each
  // proposed change and keeps the proposal with the CRM account it is for.
  app.post('/api/meetings/:id/summary', async (c) => {
    const { s, meeting, key } = await requireMeeting(c)
    const transcript = await store.get('transcripts', key)
    if (!transcript) throw new AppError(400, 'Add a transcript first.', 'no_transcript')
    const { deal } = await dealOf(s, meeting)
    // The deal as it is now, so "Now" and the drop of unchanged values are right.
    const current = deal ? { ...deal, ...(await s.crm.adapter.readDeal(deal.id)), accountName: deal.accountName, domains: deal.domains } : null
    const stages = current ? s.crm.pipelines.find((p) => p.id === current.pipeline)?.stages || [] : []
    const knownEmails = s.crm ? s.crm.contacts.map((x) => x.email).filter(Boolean) : []
    const output = await ai.summarize({
      transcript: transcript.text,
      meeting,
      deal: current,
      stages,
      crmLabel: s.crm?.label,
      today: day(now()),
      knownEmails,
    })
    const proposal = buildProposal({ output, transcript: transcript.text, deal: current, stages, knownEmails, crm: s.crm?.adapter || {}, crmAccountId: s.crm?.accountId || null, now: now() })
    await store.set('proposals', key, proposal)
    return c.json(await meetingView(s, meeting))
  })

  // A failed CRM write, in plain words.
  function writeError(error, label) {
    if (!(error instanceof TrutoApiError)) throw error
    if (error.network && !neverSent(error.cause)) {
      return new AppError(
        502,
        `Couldn't confirm the change reached ${label}. Wait a minute, then try again: the app sends the same request, so ${label} keeps one copy.`,
        'unconfirmed',
        error.message
      )
    }
    if (error.status === 409) return new AppError(502, `A contact with this email is already in ${label}.`, 'duplicate', error.message)
    const plain = plainError(error, label)
    return new AppError(502, `Couldn't save to ${label}. ${plain.error}`, plain.code, plain.details)
  }

  // Writes that run now, by idempotency key: a double click waits for the first.
  const inFlight = new Map()
  // Keys whose write failed, and how often: the next try sends a new key,
  // since Truto keeps an error answer under its key for 24 hours. After an
  // unknown result (the call may have reached Truto) the key stays the same.
  const failedKeys = new Map()
  const keyOf = (...parts) => createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 40)

  function onceFor(label) {
    return (baseKey, write) => {
      const failures = failedKeys.get(baseKey) || 0
      const key = failures ? `${baseKey}-r${failures}` : baseKey
      if (!inFlight.has(baseKey)) {
        inFlight.set(
          baseKey,
          write(key)
            .catch((error) => {
              if (!(error instanceof TrutoApiError && error.network && !neverSent(error.cause))) failedKeys.set(baseKey, failures + 1)
              throw writeError(error, label)
            })
            .finally(() => inFlight.delete(baseKey))
        )
      }
      return inFlight.get(baseKey)
    }
  }

  // "Apply selected": only the ticked change ids; the values come from the
  // stored proposal.
  app.post('/api/meetings/:id/apply', async (c) => {
    const body = await readJson(c)
    const ids = Array.isArray(body.changeIds) ? body.changeIds.filter((x) => typeof x === 'string') : []
    if (!ids.length) throw new AppError(400, 'Tick at least one change to apply.', 'nothing_ticked')
    const { s, meeting, key } = await requireMeeting(c)
    const proposal = await store.get('proposals', key)
    if (!proposal) throw new AppError(409, 'Write the summary first.', 'no_proposal')
    if (!proposal.dealId) throw new AppError(409, 'Pick a deal for this meeting, then write the summary again.', 'no_deal')
    if (!s.crm) throw new AppError(409, 'Connect HubSpot or Salesforce to apply changes.', 'not_connected')
    if (proposal.crmAccountId !== s.crm.accountId) {
      throw new AppError(409, `These changes were written for another ${s.crm.label} account. Write the summary again.`, 'other_account')
    }
    const { deal } = await dealOf(s, meeting)
    if (!deal || deal.id !== proposal.dealId) throw new AppError(409, 'The meeting has another deal now. Write the summary again.', 'other_deal')
    const unknown = ids.filter((id) => !proposal.changes.some((ch) => ch.id === id))
    if (unknown.length) throw new AppError(400, 'Some ticked changes are not in this summary any more. Reload the page.', 'unknown_change')
    let results
    try {
      results = await applyChanges({ crm: s.crm.adapter, proposal, deal, ids, meetingKey: key, once: onceFor(s.crm.label), keyOf, now: now() })
    } finally {
      // Keep what was applied, also when the deal could not be read.
      await store.set('proposals', key, proposal)
    }
    // Keep the deal shown in step with what was written.
    if (results.some((r) => r.ok && !r.already && proposal.changes.find((ch) => ch.id === r.id)?.field !== 'contact')) {
      try {
        Object.assign(deal, await s.crm.adapter.readDeal(deal.id), { accountName: deal.accountName, domains: deal.domains })
      } catch (error) {
        log(`Could not read the deal again: ${error.message}`)
      }
    }
    for (const r of results) {
      const ch = proposal.changes.find((x) => x.id === r.id)
      if (r.ok && ch.field === 'contact') s.crm.contacts.push({ id: `new-${ch.after.email}`, email: ch.after.email, name: ch.afterText, dealIds: [deal.id], accountId: deal.accountId })
    }
    log(`Apply: ${results.filter((r) => r.ok).length} of ${results.length} ticked changes written to ${s.crm.label}.`)
    return c.json({ results, view: await meetingView(s, meeting) })
  })

  app.get('/api/demo/transcripts', (c) => c.json({ transcripts: DEMO_TRANSCRIPTS.map(({ id, title, meetingTitle, text }) => ({ id, title, meetingTitle, text })) }))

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

  // Disconnect: deletes the account through Truto, then forgets all the app
  // kept for it: transcripts and summaries of its meetings, deals picked and
  // proposals for it.
  app.delete('/api/accounts/:id', async (c) => {
    const accountId = c.req.param('id')
    const accounts = await tenantAccounts()
    if (!accounts.some((a) => a.id === accountId)) throw new AppError(404, 'That account is not one of your connections.', 'not_found')
    try {
      await truto.delete(`/integrated-account/${encodeURIComponent(accountId)}`)
    } catch (error) {
      if (!(error instanceof TrutoApiError && error.status === 404)) throw error
    }
    await store.forget(accountId)
    snapshot = null
    return c.json({ disconnected: accountId })
  })

  // `npm run demo` only: Connect puts the sample account back, as the demo has
  // no real apps to sign in to. Anywhere else this answers 404.
  app.post('/api/demo/connect', async (c) => {
    if (config.demo !== true || typeof config.restoreDemoAccount !== 'function') throw new AppError(404, 'Not found', 'not_found')
    const body = await readJson(c)
    const chosen = APPS.find((a) => a.integration === body.integration)
    if (!chosen) throw new AppError(400, "integration must be one of the app's three apps.", 'bad_request')
    await config.restoreDemoAccount(chosen.integration)
    snapshot = null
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
