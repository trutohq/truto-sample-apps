// The app's server: the /api routes the pages call, and the built pages.
// Only this server holds the Truto API token and the AI key.
//
// Writes to the ATS (a stage change, a note) happen only on the recruiter's
// click, through POST routes the pages call; nothing here writes on its own,
// rejects an applicant or emails anyone. Scoring reads only (see redact.mjs).
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { AnthropicError } from '@anthropic-ai/sdk'
import { Hono } from 'hono'
import { serveStatic } from '@hono/node-server/serve-static'
import { AshbyRefusal, nextStage } from './ats/ashby.mjs'
import { ATS_PROVIDERS } from './ats/index.mjs'
import { readBusy } from './calendar.mjs'
import { createCannedScorer } from './cannedScorer.mjs'
import { plainError } from './plainError.mjs'
import { nameLeftIn, scoringInput } from './redact.mjs'
import { AiError, computeScore, createClaudeScorer, plainAiError, rankApplicants } from './scoring.mjs'
import { LENGTHS, searchWindow, suggestSlots, validTimeZone } from './slots.mjs'
import { createStore } from './store.mjs'
import { createTrutoClient, neverSent, TrutoApiError } from './truto.mjs'

// The apps the recruiter connects. `key` names the role in the app.
export const APPS = [
  ...ATS_PROVIDERS.map(({ key, integration, label, description }) => ({ key, integration, label, description })),
  { key: 'calendar', integration: 'googlecalendar', label: 'Google Calendar', description: 'Interviewers\' free and busy times' },
]

export const MAX_NOTE_LENGTH = 5000
export const MAX_MUST_HAVES = 10
export const MAX_MUST_HAVE_LENGTH = 200
// The most applicants scored on one click; the next click scores the rest.
export const MAX_SCORE_BATCH = 100
export const SCORE_CONCURRENCY = 4

class AppError extends Error {
  constructor(status, message, code, details) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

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
const sha = (value) => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex')
const keyOf = (...parts) => sha(parts.join('|')).slice(0, 40)

// Runs `fn` on each item, at most `limit` at a time, in order.
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

// The scorer: the sample one in the demo (always) and without an AI key; Claude otherwise.
export function chooseScorer(config, anthropicFetch) {
  if (config.demo === true || !config.anthropicKey) return createCannedScorer()
  return createClaudeScorer({ apiKey: config.anthropicKey, fetchImpl: anthropicFetch, baseURL: config.anthropicUrl })
}

export function createApp({ config, fetchImpl = fetch, anthropicFetch, scorer, sleep, now = () => Date.now(), log = console.log, distDir, callTimeoutMs }) {
  const truto = createTrutoClient({ token: config.token, apiUrl: config.apiUrl, fetchImpl, sleep, log, timeoutMs: callTimeoutMs })
  const store = createStore(config.dataFile)
  const scoring = scorer || chooseScorer(config, anthropicFetch)
  const origins = allowedOrigins([config.port, ...(config.pagePorts || [])])
  const appOfAccount = new Map()
  const app = new Hono()

  const localOnly = async (c, next) => {
    if (!LOCAL_HOSTS.has(hostName(c.req.header('host')))) {
      return c.json({ error: 'The app answers only on this computer (127.0.0.1 or localhost).', code: 'not_local' }, 403)
    }
    await next()
  }
  const sameOrigin = async (c, next) => {
    const origin = c.req.header('origin')
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && origin && !origins.has(origin)) {
      return c.json({ error: 'The app takes changes only from its own pages.', code: 'foreign_origin' }, 403)
    }
    await next()
  }
  app.use('/api/*', localOnly, sameOrigin)
  app.use('/api/*', async (c, next) => {
    await next()
    c.res.headers.set('Cache-Control', 'no-store')
  })

  app.onError((error, c) => {
    if (error instanceof AppError) {
      return c.json({ error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) }, error.status)
    }
    if (error instanceof TrutoApiError || error instanceof AshbyRefusal) {
      log(`Truto error: ${error.message}`)
      return c.json({ ...plainError(error, appOfAccount.get(error.accountId) || error.appName || null), truto_status: error.status ?? null }, 502)
    }
    if (error instanceof AiError || error instanceof AnthropicError) {
      log(`AI error: ${error.code || error.name}: ${error.status ?? ''}`)
      return c.json(plainAiError(error), 502)
    }
    log(`Unexpected error: ${error.stack || error.message}`)
    return c.json(plainError(error), 500)
  })

  async function tenantAccounts() {
    const accounts = await truto.listAll('/integrated-account', { tenant_id: config.tenantId })
    for (const account of accounts) {
      appOfAccount.set(account.id, APPS.find((a) => a.integration === account.integration?.name)?.label || account.integration?.name || null)
    }
    return accounts
  }

  // The account of each role: an active one first.
  function accountsByApp(accounts) {
    const out = {}
    for (const a of APPS) {
      const all = accounts.filter((x) => x.integration?.name === a.integration)
      out[a.key] = all.find((x) => x.status === 'active') || all[0] || null
    }
    return out
  }

  // The connected ATS, ready to call, or a plain sentence.
  async function requireAts() {
    const account = accountsByApp(await tenantAccounts()).ats
    const provider = ATS_PROVIDERS.find((p) => p.integration === account?.integration?.name)
    if (!account || !provider) throw new AppError(409, 'Connect Ashby on the Connections page to see your jobs.', 'not_connected')
    if (statusOf(account) === 'reconnect') throw new AppError(409, `Reconnect ${provider.label} on the Connections page.`, 'needs_reconnect')
    return { account, label: provider.label, ats: withName(provider.create(truto, account.id), provider.label) }
  }

  // Ashby's own refusals name the app, so the sentence can too.
  function withName(ats, label) {
    return new Proxy(ats, {
      get(target, prop) {
        const value = target[prop]
        if (typeof value !== 'function') return value
        return async (...args) => {
          try {
            return await value.apply(target, args)
          } catch (error) {
            if (error instanceof AshbyRefusal) error.appName = label
            throw error
          }
        }
      },
    })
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

  // The score shown for an applicant: the saved results, when they were for
  // the job's current must-haves and the current scorer.
  function shownScore(saved, mustHavesHash) {
    if (!saved || saved.mustHavesHash !== mustHavesHash || saved.scorer !== scoring.kind) return null
    return { ...computeScore(saved.results), checkByHand: saved.checkByHand === true, results: saved.results, by: saved.by, at: saved.at }
  }

  // Scores one application: reads the candidate and notes, redacts, and asks
  // the scorer, unless the same input was scored before.
  async function scoreOne(ats, accountId, application, job, mustHaves) {
    const [candidate, notes] = await Promise.all([ats.getCandidate(application.candidateId), ats.listNotes(application.candidateId)])
    const input = scoringInput({ job, mustHaves, candidate, notes })
    const hash = sha({ input, scorer: scoring.kind })
    const saved = await store.score(accountId, application.id)
    if (saved && saved.hash === hash && saved.scorer === scoring.kind) return { entry: saved, reused: true }
    const entry = { hash, mustHavesHash: sha(mustHaves), scorer: scoring.kind, at: new Date(now()).toISOString() }
    // The profile still holds a part of the name (a first name alone, or a
    // name that is also a word such as Ruby, Will or No): removing it could
    // change the meaning, so nothing is scored.
    if (nameLeftIn({ candidate, notes })) {
      const results = mustHaves.map((mustHave) => ({ mustHave, result: 'no_evidence', reason: 'Not scored: the profile uses the applicant\'s name.' }))
      return { entry: { ...entry, results, by: 'nobody', checkByHand: true }, reused: false }
    }
    const { results, by } = await scoring.score(input)
    return { entry: { ...entry, results, by }, reused: false }
  }

  // The stages of the application's own interview plan (Ashby: the plan of
  // its current stage, which can differ from the job's default plan).
  async function stagesOf(ats, application, job) {
    const planId = application.stage?.planId || job.defaultPlanId
    return planId ? ats.listStages(planId) : []
  }

  app.get('/api/accounts', async (c) => {
    const byApp = accountsByApp(await tenantAccounts())
    return c.json({
      demo: config.demo === true,
      scorer: scoring.label,
      apps: APPS.map((a) => ({ ...a, account: byApp[a.key] ? { id: byApp[a.key].id, status: statusOf(byApp[a.key]) } : null })),
    })
  })

  app.get('/api/jobs', async (c) => {
    const { ats, label } = await requireAts()
    const jobs = await ats.listJobs()
    return c.json({ ats: label, jobs: jobs.map((j) => ({ id: j.id, title: j.title })).sort((a, b) => a.title.localeCompare(b.title)) })
  })

  app.get('/api/jobs/:id', async (c) => {
    const { ats, account, label } = await requireAts()
    const job = await ats.getJob(c.req.param('id'))
    const [mustHaves, { applications, more }] = await Promise.all([store.mustHaves(account.id, job.id), ats.listApplications(job.id)])
    const mustHavesHash = sha(mustHaves)
    const applicants = await Promise.all(
      applications.map(async (a) => ({
        id: a.id,
        name: a.name,
        stage: a.stage?.title || null,
        appliedAt: a.appliedAt,
        score: shownScore(await store.score(account.id, a.id), mustHavesHash),
      }))
    )
    const ranked = rankApplicants(applicants).map(({ score, ...a }) => ({
      ...a,
      score: score && { score: score.score, checkByHand: score.checkByHand, recommendation: score.recommendation, met: score.met, partly: score.partly, notMet: score.notMet, noEvidence: score.noEvidence },
    }))
    return c.json({ ats: label, scorer: scoring.label, job: { id: job.id, title: job.title }, mustHaves, applicants: ranked, more })
  })

  app.put('/api/jobs/:id/must-haves', async (c) => {
    const { mustHaves } = await readJson(c)
    if (!Array.isArray(mustHaves) || mustHaves.some((m) => typeof m !== 'string')) {
      throw new AppError(400, 'mustHaves must be a list of sentences.', 'bad_request')
    }
    const list = [...new Set(mustHaves.map((m) => m.trim()).filter(Boolean))]
    if (!list.length) throw new AppError(400, 'Write at least one must-have.', 'bad_request')
    if (list.length > MAX_MUST_HAVES) throw new AppError(400, `A job can have at most ${MAX_MUST_HAVES} must-haves.`, 'bad_request')
    if (list.some((m) => m.length > MAX_MUST_HAVE_LENGTH)) {
      throw new AppError(400, `Each must-have can have at most ${MAX_MUST_HAVE_LENGTH} characters.`, 'bad_request')
    }
    const { ats, account } = await requireAts()
    const job = await ats.getJob(c.req.param('id'))
    await store.saveMustHaves(account.id, job.id, list)
    return c.json({ mustHaves: list })
  })

  // "Score applicants": the job's applicants without a current score, up to MAX_SCORE_BATCH.
  app.post('/api/jobs/:id/score', async (c) => {
    const { ats, account } = await requireAts()
    const job = await ats.getJob(c.req.param('id'))
    const mustHaves = await store.mustHaves(account.id, job.id)
    if (!mustHaves.length) throw new AppError(409, 'Write the job\'s must-haves first, then score.', 'no_must_haves')
    const mustHavesHash = sha(mustHaves)
    const { applications } = await ats.listApplications(job.id)
    const pending = []
    for (const a of applications) if (!shownScore(await store.score(account.id, a.id), mustHavesHash)) pending.push(a)
    const batch = pending.slice(0, MAX_SCORE_BATCH)
    const done = []
    const failed = []
    let stop = null
    await mapLimit(batch, SCORE_CONCURRENCY, async (a) => {
      if (stop) return
      try {
        const { entry, reused } = await scoreOne(ats, account.id, a, job, mustHaves)
        done.push([a.id, entry, reused])
      } catch (error) {
        // One applicant Claude declined or answered oddly: go on with the rest.
        if (error instanceof AiError) {
          failed.push({ id: a.id, name: a.name, ...plainAiError(error) })
          return
        }
        stop = stop || error
      }
    })
    if (done.length) await store.saveScores(account.id, done.map(([id, entry]) => [id, entry]))
    log(`Scoring: ${done.filter((d) => !d[2]).length} scored, ${done.filter((d) => d[2]).length} unchanged, ${failed.length} failed, by ${scoring.label}.`)
    if (stop) throw stop
    return c.json({ scored: done.length, failed: failed.map(({ id, name, error, code }) => ({ id, name, error, code })), remaining: pending.length - batch.length })
  })

  // One applicant: what the recruiter needs to decide.
  app.get('/api/applications/:id', async (c) => {
    const { ats, account, label } = await requireAts()
    const application = await ats.getApplication(c.req.param('id'))
    const job = await ats.getJob(application.jobId)
    const [candidate, notes, stages, mustHaves] = await Promise.all([
      ats.getCandidate(application.candidateId),
      ats.listNotes(application.candidateId),
      stagesOf(ats, application, job),
      store.mustHaves(account.id, job.id),
    ])
    const score = shownScore(await store.score(account.id, application.id), sha(mustHaves))
    return c.json({
      ats: label,
      scorer: scoring.label,
      application: { id: application.id, status: application.status, stage: application.stage, appliedAt: application.appliedAt },
      job: { id: job.id, title: job.title },
      candidate: {
        name: candidate.name,
        emails: candidate.emails,
        phones: candidate.phones,
        position: candidate.position,
        company: candidate.company,
        location: candidate.location,
        tags: candidate.tags,
      },
      notes: notes.slice(0, 20),
      stages: stages.map(({ id, title, type }) => ({ id, title, type })),
      nextStage: application.status === 'Active' ? nextStage(stages, application.stage) : null,
      interviewers: job.team,
      mustHaves,
      score,
    })
  })

  // "Score again" on one applicant.
  app.post('/api/applications/:id/score', async (c) => {
    const { ats, account } = await requireAts()
    const application = await ats.getApplication(c.req.param('id'))
    const job = await ats.getJob(application.jobId)
    const mustHaves = await store.mustHaves(account.id, job.id)
    if (!mustHaves.length) throw new AppError(409, 'Write the job\'s must-haves first, then score.', 'no_must_haves')
    const { entry } = await scoreOne(ats, account.id, application, job, mustHaves)
    await store.saveScores(account.id, [[application.id, entry]])
    return c.json({ score: shownScore(entry, sha(mustHaves)) })
  })

  // A failed ATS write, in plain words.
  function writeError(error, label) {
    if (error instanceof AshbyRefusal) {
      const plain = plainError(error, label)
      return new AppError(502, `Couldn't save to ${label}. ${plain.error}`, plain.code, plain.details)
    }
    if (!(error instanceof TrutoApiError)) return error
    if (error.network && !neverSent(error.cause)) {
      return new AppError(
        502,
        `Couldn't confirm the change reached ${label}. Wait a minute, then try again: the app sends the same request, so it happens once.`,
        'unconfirmed',
        error.message
      )
    }
    const plain = plainError(error, label)
    return new AppError(502, `Couldn't save to ${label}. ${plain.error}`, plain.code, plain.details)
  }

  // Writes that run now, by key: a double click waits for the first.
  const inFlight = new Map()
  const failedKeys = new Map()
  function once(baseKey, label, write) {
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

  // "Advance": moves the application to the stage the page showed as next.
  // The server reads the application again and checks that stage is still
  // the next one, so a second click never moves it two stages.
  app.post('/api/applications/:id/advance', async (c) => {
    const { stageId } = await readJson(c)
    if (typeof stageId !== 'string' || !stageId) throw new AppError(400, 'stageId must be a stage id.', 'bad_request')
    const { ats, account, label } = await requireAts()
    const application = await ats.getApplication(c.req.param('id'))
    if (application.stage?.id === stageId) return c.json({ stage: application.stage, already: true })
    if (application.status !== 'Active') throw new AppError(409, `This application is ${String(application.status || 'closed').toLowerCase()} in ${label}, so the app can't move it.`, 'not_active')
    const job = await ats.getJob(application.jobId)
    const next = nextStage(await stagesOf(ats, application, job), application.stage)
    if (!next || next.id !== stageId) {
      throw new AppError(409, `The applicant's stage changed in ${label} since this page opened. Reload the page to see where they are now.`, 'stage_changed')
    }
    await once(`ai-recruiter-stage-${keyOf(account.id, application.id, application.stage?.id || '', stageId)}`, label, (key) =>
      ats.changeStage(application.id, stageId, key)
    )
    log(`Advanced an application to the next stage in ${label}.`)
    return c.json({ stage: { id: next.id, title: next.title } })
  })

  // "Add note": a plain-text note on the candidate, with no notifications.
  // The page sends a new clickId with each press of Save, and the same one
  // when it sends a press again: a repeat of one press writes once, and two
  // presses with the same text write two notes.
  app.post('/api/applications/:id/notes', async (c) => {
    const { text, clickId } = await readJson(c)
    const body = typeof text === 'string' ? text.trim() : ''
    if (!body) throw new AppError(400, 'Write the note first.', 'bad_request')
    if (body.length > MAX_NOTE_LENGTH) throw new AppError(400, `A note can have at most ${MAX_NOTE_LENGTH} characters.`, 'bad_request')
    if (typeof clickId !== 'string' || !/^[\w-]{1,100}$/.test(clickId)) throw new AppError(400, 'Reload the page, then save the note again.', 'bad_request')
    const { ats, account, label } = await requireAts()
    const application = await ats.getApplication(c.req.param('id'))
    if (!application.candidateId) throw new AppError(409, `${label} didn't say who applied, so the note has nowhere to go.`, 'no_candidate')
    await once(`ai-recruiter-note-${keyOf(account.id, application.candidateId, clickId, body)}`, label, (key) => ats.addNote(application.candidateId, body, key))
    log(`Added a note in ${label}.`)
    return c.json({ added: true })
  })

  // "Suggest slots": times when every chosen interviewer is free. Reads only.
  app.post('/api/applications/:id/slots', async (c) => {
    const { interviewers, minutes, timeZone } = await readJson(c)
    if (!LENGTHS.includes(minutes)) throw new AppError(400, `minutes must be one of ${LENGTHS.join(', ')}.`, 'bad_request')
    if (!validTimeZone(timeZone)) throw new AppError(400, 'timeZone must be a time zone name, such as Europe/London.', 'bad_request')
    if (!Array.isArray(interviewers) || !interviewers.length || interviewers.some((e) => typeof e !== 'string')) {
      throw new AppError(400, 'Choose at least one interviewer.', 'bad_request')
    }
    const { ats } = await requireAts()
    const application = await ats.getApplication(c.req.param('id'))
    const job = await ats.getJob(application.jobId)
    const team = new Set(job.team.map((m) => m.email))
    const wanted = [...new Set(interviewers.map((e) => e.toLowerCase()))]
    if (wanted.some((e) => !team.has(e))) throw new AppError(400, 'Choose interviewers from the job\'s hiring team.', 'bad_request')
    const calendar = accountsByApp(await tenantAccounts()).calendar
    if (!calendar) throw new AppError(409, 'Connect Google Calendar on the Connections page to suggest times.', 'not_connected')
    if (statusOf(calendar) === 'reconnect') throw new AppError(409, 'Reconnect Google Calendar on the Connections page.', 'needs_reconnect')
    const at = now()
    const { from, to } = searchWindow(at, timeZone)
    const { busy, unreadable, via } = await readBusy(truto, calendar.id, wanted, { from, to, log })
    const readable = wanted.filter((e) => !unreadable.includes(e))
    const slots = readable.length ? suggestSlots({ busy, now: at, timeZone, minutes }) : []
    return c.json({ slots, unreadable, via, timeZone })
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
    if (given) {
      const accounts = await tenantAccounts()
      if (!accounts.some((a) => a.id === given)) throw new AppError(404, 'That account is not one of your connections.', 'not_found')
      const { link_token } = await truto.post('/link-token', { integrated_account_id: given })
      return c.json({ link_token })
    }
    const { link_token } = await truto.post('/link-token', { tenant_id: config.tenantId })
    return c.json({ link_token })
  })

  // Disconnect: deletes the account through Truto, then drops all the app kept for it.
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
    return c.json({ disconnected: accountId })
  })

  // `npm run demo` only: Connect puts the sample account back. Anywhere else this answers 404.
  app.post('/api/demo/connect', async (c) => {
    if (config.demo !== true || typeof config.restoreDemoAccount !== 'function') throw new AppError(404, 'Not found', 'not_found')
    const body = await readJson(c)
    const chosen = APPS.find((a) => a.integration === body.integration)
    if (!chosen) throw new AppError(400, 'integration must be one of the app\'s apps.', 'bad_request')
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
