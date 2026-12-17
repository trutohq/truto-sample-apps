// A stand-in for api.truto.one, for the tests and `npm run demo`. It serves
// a recruiting team's Ashby and Google Calendar through the Proxy API, and
// refuses what the real API and the apps behind it refuse. Each rule names
// where it comes from:
// - Truto's API: truto.one/docs (api-reference; openapi.yml for /link-token,
//   /integrated-account and /proxy, custom methods as POST /proxy/{resource}/{method}).
// - The resources each app has: truto.one/integrations/detail/{ashby,googlecalendar}.
// - Ashby's own rules: developers.ashbyhq.com/reference (job.list, job.info,
//   interviewStage.list, application.list, application.info,
//   application.changeStage, candidate.info, candidate.listNotes,
//   candidate.createNote) and its API key permissions.
// - Google Calendar's: developers.google.com/calendar/api/v3/reference (freebusy.query, events.list).
// How Truto passes on an Ashby `{ success: false }` answer is checked in the
// live check (see README): here a refused write or read of one record comes
// back as Ashby sends it (200, success false), and a refused list as a 400.
import { createServer } from 'node:http'
import { seedAccounts } from './seed.mjs'

export const VALID_TOKEN = 'test-api-token'

// The Proxy resources and methods each app has (integration catalog pages).
const RESOURCES = {
  ashby: {
    jobs: ['list', 'get'],
    interview_stages: ['list'],
    applications: ['list', 'get', 'change_stage'],
    candidates: ['get'],
    candidate_notes: ['list', 'create'],
  },
  googlecalendar: { events: ['list', 'get'], free_busy: ['list'], calendars: ['list'] },
}
// The Ashby API key permission each call needs (Ashby's API reference, "Permissions").
const ASHBY_PERMISSION = {
  jobs: 'jobsRead',
  interview_stages: 'interviewsRead',
  applications: 'candidatesRead',
  candidates: 'candidatesRead',
  candidate_notes: 'candidatesRead',
}
const ASHBY_WRITE_PERMISSION = 'candidatesWrite'
// application.list status filter (Ashby: ApplicationStatus).
const APPLICATION_STATUSES = ['Active', 'Hired', 'Archived', 'Lead']
const JOB_STATUSES = ['Open', 'Closed', 'Archived', 'Draft']
const CHANGE_STAGE_FIELDS = ['applicationId', 'interviewStageId', 'archiveReasonId', 'archiveEmail']
const CREATE_NOTE_FIELDS = ['candidateId', 'note', 'sendNotifications', 'isPrivate', 'createdAt']

export async function startFakeTruto({
  accounts,
  now = () => Date.now(),
  seed = {},
  pageSize = 100,
  // Google accounts without Truto's free_busy resource (an older catalog): Truto answers 400.
  noFreeBusy = false,
  // Paths that answer the app's 429 once, with Retry-After: 1.
  rateLimitOnce = [],
  // Failures on purpose: [{ path, method, status, remote, times, drop, hang, body }].
  faults = [],
  delayMs = 0,
  port = 0,
} = {}) {
  const state = {
    accounts: accounts || seedAccounts({ now: now(), ...seed }),
    calls: [],
    idempotent: new Map(),
    nextId: 1,
  }
  const resources = structuredClone(RESOURCES)
  if (noFreeBusy) resources.googlecalendar.free_busy = []
  const findAccount = (id) => state.accounts.find((a) => a.id === id)
  const limited = new Set(rateLimitOnce)
  const pending = faults.map((f) => ({ times: 1, ...f }))
  const takeFault = (path, method) => {
    const fault = pending.find((f) => (f.path === path || (f.path instanceof RegExp && f.path.test(path))) && (!f.method || f.method === method) && f.times > 0)
    if (fault) fault.times--
    return fault
  }

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers })
    res.end(JSON.stringify(body))
  }
  const refuse = (res, status, message, extra = {}) => send(res, status, { statusCode: status, error: errorName(status), message, ...extra })
  const faultBody = (fault) =>
    fault.body || {
      statusCode: fault.status,
      error: errorName(fault.status),
      message: fault.remote ? `The connected app answered ${fault.status}` : `Truto answered ${fault.status}`,
      ...(fault.remote ? { truto_is_remote_error: true } : {}),
    }

  const page = (url, list) => {
    const size = Math.min(Number(url.searchParams.get('limit') || pageSize), pageSize)
    const start = Number(url.searchParams.get('next_cursor') || 0)
    const next = start + size < list.length ? String(start + size) : null
    return { result: list.slice(start, start + size), next_cursor: next }
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    let raw = ''
    for await (const chunk of req) raw += chunk
    let body
    try {
      body = raw ? JSON.parse(raw) : undefined
    } catch {
      return refuse(res, 400, 'The body is not valid JSON')
    }
    state.calls.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, headers: req.headers })
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs))

    if (limited.delete(url.pathname)) {
      return send(res, 429, { statusCode: 429, error: 'Too Many Requests', message: 'Rate limited', truto_is_remote_error: true }, { 'Retry-After': '1' })
    }
    const fault = takeFault(url.pathname, req.method)
    if (fault?.hang) return
    if (fault?.drop) return req.socket.destroy()
    if (fault) return send(res, fault.status, faultBody(fault), fault.headers || {})

    // Every call needs `Authorization: Bearer <API token>` (openapi.yml BearerAuth).
    if (req.headers.authorization !== `Bearer ${VALID_TOKEN}`) return refuse(res, 401, 'Unauthorized')

    if (req.method === 'POST' && url.pathname === '/link-token') {
      // New connection: tenant_id. Reconnect: integrated_account_id and not tenant_id (openapi.yml /link-token).
      if (body?.integrated_account_id) {
        if (body.tenant_id) return refuse(res, 400, 'Do not send tenant_id when reauthorizing an integrated account')
        if (!findAccount(body.integrated_account_id)) return refuse(res, 404, 'Integrated account not found')
      } else if (!body?.tenant_id) {
        return refuse(res, 400, 'tenant_id is required')
      }
      return send(res, 201, { link_token: `trtlnk_${'a'.repeat(64)}` })
    }

    if (req.method === 'GET' && url.pathname === '/integrated-account') {
      const tenant = url.searchParams.get('tenant_id')
      return send(res, 200, page(url, state.accounts.filter((a) => !tenant || a.tenant_id === tenant).map(publicAccount)))
    }

    const deletePath = url.pathname.match(/^\/integrated-account\/([^/]+)$/)
    if (deletePath && req.method === 'DELETE') {
      const account = findAccount(deletePath[1])
      if (!account) return refuse(res, 404, 'Integrated account not found')
      state.accounts = state.accounts.filter((a) => a !== account)
      return send(res, 200, { id: account.id })
    }

    const proxy = url.pathname.match(/^\/proxy\/([^/]+)(?:\/([^/]+))?$/)
    if (!proxy) return refuse(res, 404, 'Not Found')
    const [, resource, second] = proxy
    const accountId = url.searchParams.get('integrated_account_id')
    if (!accountId) return refuse(res, 400, 'integrated_account_id is required')
    const account = findAccount(accountId)
    if (!account) return refuse(res, 404, 'Integrated account not found')
    if (account.status === 'needs_reauth') {
      return send(res, 401, { statusCode: 401, error: 'Unauthorized', message: 'The integrated account needs to be reconnected.', truto_error_code: 'integrated_account_needs_reauth' })
    }
    const integration = account.integration.name
    const known = resources[integration]?.[resource] || []
    // A custom method: POST /proxy/{resource}/{method}.
    const custom = req.method === 'POST' && second && known.includes(second) && !['list', 'get', 'create', 'update', 'delete'].includes(second) ? second : null
    const recordId = custom ? null : second
    const method = custom || (req.method === 'GET' ? (recordId ? 'get' : 'list') : req.method === 'POST' && !recordId ? 'create' : null)
    if (!method || !known.includes(method)) return refuse(res, 400, `Method ${method || req.method.toLowerCase()} is not defined for resource ${resource}`)

    // Idempotency-Key: the same key, path and account within 24 hours returns
    // the first answer, whatever its status (openapi.yml IdempotencyKey).
    const key = req.headers['idempotency-key']
    const memo = key && `${key}|${url.pathname}|${accountId}`
    if (memo && state.idempotent.has(memo)) {
      const first = state.idempotent.get(memo)
      return send(res, first.status, first.body)
    }
    const answer = (status, payload) => {
      if (memo) state.idempotent.set(memo, { status, body: payload })
      return send(res, status, payload)
    }
    const appError = (status, payload) => answer(status, { ...payload, truto_is_remote_error: true })
    const ctx = { account, resource, recordId, method, url, body, answer, appError }
    if (integration === 'ashby') return ashby(ctx)
    if (integration === 'googlecalendar') return calendar(ctx)
    return refuse(res, 400, `Unsupported integration ${integration}`)
  })

  // Ashby's API, as the Proxy API passes it on.
  function ashby({ account, resource, recordId, method, url, body, answer, appError }) {
    const data = account.data
    const q = (name) => url.searchParams.get(name)
    // Ashby's refusal: { success: false, errors: [...] } (its ErrorResponse).
    const refused = (...errors) => answer(200, { success: false, errors })
    const listRefused = (message) => appError(400, { success: false, errors: [message] })
    const ok = (results) => answer(200, { success: true, results })
    const writes = method === 'change_stage' || method === 'create'
    const needs = writes ? ASHBY_WRITE_PERMISSION : ASHBY_PERMISSION[resource]
    if (!data.permissions.includes(needs)) {
      return appError(403, { success: false, errorInfo: { code: 'missing_endpoint_permission', message: `Missing permission: ${needs}` }, errors: ['missing_endpoint_permission'] })
    }

    if (resource === 'jobs') {
      if (method === 'get') {
        const job = data.jobs.find((j) => j.id === recordId)
        return job ? ok(job) : refused('not_found')
      }
      const status = url.searchParams.getAll('status')
      if (status.some((s) => !JOB_STATUSES.includes(s))) return listRefused(`Invalid job status: ${status.join(', ')}`)
      return answer(200, page(url, data.jobs.filter((j) => !status.length || status.includes(j.status))))
    }
    if (resource === 'interview_stages') {
      // interviewStage.list: interviewPlanId is required.
      const planId = q('interviewPlanId')
      if (!planId) return listRefused('interviewPlanId is required')
      const stages = data.plans[planId]
      if (!stages) return listRefused('invalid_input: no interview plan with this id')
      return answer(200, page(url, stages))
    }
    if (resource === 'applications' && method === 'list') {
      const status = q('status')
      if (status && !APPLICATION_STATUSES.includes(status)) return listRefused(`Invalid application status: ${status}`)
      const jobId = q('jobId')
      const listed = data.applications.filter((a) => (!status || a.status === status) && (!jobId || a.job.id === jobId))
      return answer(200, page(url, listed))
    }
    if (resource === 'applications' && method === 'get') {
      const found = data.applications.find((a) => a.id === recordId)
      return found ? ok(found) : refused('application_not_found')
    }
    if (resource === 'applications' && method === 'change_stage') {
      // application.changeStage: applicationId and interviewStageId, both required.
      const extra = Object.keys(body || {}).filter((k) => !CHANGE_STAGE_FIELDS.includes(k))
      if (extra.length) return refused(`Unknown fields: ${extra.join(', ')}`)
      if (!body?.applicationId || !body?.interviewStageId) return refused('applicationId and interviewStageId are required')
      const application = data.applications.find((a) => a.id === body.applicationId)
      if (!application) return refused('application_not_found')
      // The stage must be in the application's own interview plan.
      const planId = application.currentInterviewStage?.interviewPlanId
      const target = (data.plans[planId] || []).find((s) => s.id === body.interviewStageId)
      if (!target) return refused('invalid_input: the interview stage is not in the application\'s interview plan')
      // Moving to an Archived stage needs an archive reason.
      if (target.type === 'Archived' && !body.archiveReasonId) return refused('archiveReasonId is required to move an application to an Archived stage')
      application.currentInterviewStage = target
      if (target.type === 'Archived') application.status = 'Archived'
      return ok(application)
    }
    if (resource === 'candidates') {
      const found = data.candidates.find((c) => c.id === recordId)
      return found ? ok(found) : refused('candidate_not_found')
    }
    if (resource === 'candidate_notes' && method === 'list') {
      const candidateId = q('candidateId')
      if (!candidateId) return listRefused('candidateId is required')
      if (!data.candidates.some((c) => c.id === candidateId)) return listRefused('candidate_not_found')
      return answer(200, page(url, data.notes.filter((n) => n.candidateId === candidateId)))
    }
    if (resource === 'candidate_notes' && method === 'create') {
      // candidate.createNote: no other fields; the note is a string or { type, value }.
      const extra = Object.keys(body || {}).filter((k) => !CREATE_NOTE_FIELDS.includes(k))
      if (extra.length) return refused(`Unknown fields: ${extra.join(', ')}`)
      if (!body?.candidateId || body.note === undefined) return refused('candidateId and note are required')
      if (!data.candidates.some((c) => c.id === body.candidateId)) return refused('candidate_not_found')
      const note = body.note
      const valid = typeof note === 'string' ? note.length > 0 : note && ['text/plain', 'text/html'].includes(note.type) && typeof note.value === 'string' && note.value.length > 0
      if (!valid) return refused('note must be text, or { type: text/plain or text/html, value }')
      const created = {
        id: `note-new-${state.nextId++}`,
        candidateId: body.candidateId,
        content: typeof note === 'string' ? note : note.value,
        createdAt: new Date(now()).toISOString(),
        sendNotifications: body.sendNotifications === true,
      }
      data.notes.push(created)
      return ok(created)
    }
    return refused(`Unsupported ${method} on ${resource}`)
  }

  // Google Calendar, as the Proxy API passes it on.
  function calendar({ account, resource, method, url, answer, appError }) {
    const calendars = account.data.calendars
    const googleError = (status, message, reason) => appError(status, { error: { code: status, message, errors: [{ domain: 'global', reason, message }] } })
    const timeMin = url.searchParams.get('timeMin')
    const timeMax = url.searchParams.get('timeMax')

    if (resource === 'free_busy') {
      // freebusy.query: timeMin, timeMax and items are required.
      if (!timeMin || !timeMax) return googleError(400, 'Missing timeMin or timeMax.', 'required')
      const ids = [...url.searchParams.entries()].filter(([k]) => /^items\[\d+\]\[id\]$/.test(k)).map(([, v]) => v)
      if (!ids.length) return googleError(400, 'Missing items.', 'required')
      const out = {}
      for (const id of ids) {
        const cal = calendars[id]
        // A calendar not shared with the account: an error for that calendar only.
        if (!cal || cal.access === 'none') {
          out[id] = { errors: [{ domain: 'global', reason: 'notFound' }], busy: [] }
          continue
        }
        out[id] = { busy: busyTimes(cal.events, id, timeMin, timeMax) }
      }
      return answer(200, { result: [{ kind: 'calendar#freeBusy', timeMin, timeMax, calendars: out }], next_cursor: null })
    }
    if (resource === 'events' && method === 'list') {
      // calendar_list_events needs calendar_id (catalog page).
      const calendarId = url.searchParams.get('calendar_id')
      if (!calendarId) return appError(400, { statusCode: 400, error: 'Bad Request', message: 'calendar_id is required' })
      const cal = calendars[calendarId]
      if (!cal || cal.access === 'none') return googleError(404, 'Not Found', 'notFound')
      // "See only free/busy" sharing does not allow reading events.
      if (cal.access === 'freeBusy') return googleError(403, 'The caller does not have permission', 'forbidden')
      const listed = cal.events.filter((e) => overlaps(e, timeMin, timeMax))
      if (url.searchParams.get('orderBy') === 'startTime') listed.sort((a, b) => (startOf(a) < startOf(b) ? -1 : 1))
      return answer(200, page(url, listed))
    }
    return answer(200, { result: [], next_cursor: null })
  }

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  return {
    url: baseUrl,
    state,
    account: (id) => findAccount(id),
    restore: (integration) => {
      if (state.accounts.some((a) => a.integration?.name === integration)) return false
      const fresh = seedAccounts({ now: now(), ...seed }).find((a) => a.integration.name === integration)
      if (!fresh) return false
      state.accounts.push(fresh)
      return true
    },
    close: () =>
      new Promise((resolve) => {
        server.close(resolve)
        server.closeAllConnections()
      }),
  }
}

const startOf = (e) => e.start?.dateTime || `${e.start?.date}T00:00:00.000Z`
const endOf = (e) => e.end?.dateTime || `${e.end?.date}T00:00:00.000Z`
const overlaps = (e, min, max) => (!min || Date.parse(endOf(e)) > Date.parse(min)) && (!max || Date.parse(startOf(e)) < Date.parse(max))

// Google's free/busy: confirmed, opaque events the calendar's owner did not decline, clipped to the window.
function busyTimes(events, email, timeMin, timeMax) {
  return events
    .filter((e) => e.status !== 'cancelled' && e.transparency !== 'transparent')
    .filter((e) => !(e.attendees || []).some((a) => (a.self || a.email === email) && a.responseStatus === 'declined'))
    .filter((e) => overlaps(e, timeMin, timeMax))
    .map((e) => ({
      start: new Date(Math.max(Date.parse(startOf(e)), Date.parse(timeMin))).toISOString(),
      end: new Date(Math.min(Date.parse(endOf(e)), Date.parse(timeMax))).toISOString(),
    }))
}

function publicAccount({ data: _data, ...rest }) {
  return rest
}

function errorName(status) {
  return (
    {
      400: 'Bad Request',
      401: 'Unauthorized',
      402: 'Payment Required',
      403: 'Forbidden',
      404: 'Not Found',
      409: 'Conflict',
      429: 'Too Many Requests',
      500: 'Internal Server Error',
      502: 'Bad Gateway',
      503: 'Service Unavailable',
      504: 'Gateway Timeout',
    }[status] || 'Error'
  )
}
