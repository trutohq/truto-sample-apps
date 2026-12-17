// A stand-in for api.truto.one, for the tests and `npm run demo`. It serves
// the founder's HubSpot, Gmail and Google Calendar through the Proxy API, and
// refuses what the real API and the apps behind it refuse. Each rule names
// where it comes from:
// - Truto's API: truto.one/docs (api-reference; openapi.yml for /link-token,
//   /integrated-account and /proxy), and its Google guide
//   (truto.one/docs/guides/integrations/google) for the Google app's limits.
// - The resources each app has: truto.one/integrations/detail/{hubspot,gmail,googlecalendar}.
// - HubSpot's own errors: developers.hubspot.com/docs/api/error-handling and the CRM object guides.
import { createServer } from 'node:http'
import { seedAccounts } from './seed.mjs'

export const VALID_TOKEN = 'test-api-token'
// Truto's free plan: 2,500 weighted calls on its Google app, once (Google guide, "Free limits").
export const GOOGLE_FREE_CALLS = 2500

// The Proxy resources and methods each app has (integration catalog pages).
const RESOURCES = {
  hubspot: { contacts: ['list', 'get', 'create'], companies: ['list', 'get'], deals: ['list', 'get', 'update'], pipelines: ['list', 'get'], notes: ['list', 'get', 'create'] },
  gmail: { messages: ['list', 'get'], threads: ['list', 'get'], labels: ['list'], oauth_user_info: ['list'] },
  googlecalendar: { events: ['list', 'get'], calendars: ['list'], oauth_user_info: ['list'] },
}
// Google's weight per call on Truto's Google app: a thread get is 2, the rest 1 (Google guide).
const googleWeight = (resource, method) => (resource === 'threads' && method === 'get' ? 2 : 1)

export async function startFakeTruto({
  accounts,
  now = () => Date.now(),
  seed = {},
  pageSize = 100,
  // Paths that answer the app's 429 once, with Retry-After: 1.
  rateLimitOnce = [],
  // Failures on purpose: [{ path, method, status, remote, times, drop, hang, body }].
  // `times` answers (default 1; Infinity for a lasting outage). `remote: true`
  // marks the error as the connected app's (`truto_is_remote_error`).
  faults = [],
  // Every answer waits this long first (a slow Truto or app).
  delayMs = 0,
  googleCallLimit = GOOGLE_FREE_CALLS,
  port = 0,
} = {}) {
  const state = {
    accounts: accounts || seedAccounts({ now: now(), ...seed }),
    calls: [],
    idempotent: new Map(),
    googleCalls: 0,
    nextId: 1,
  }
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
  // http-errors-enhanced's shape, which Truto's onError answers with.
  const refuse = (res, status, message, extra = {}) => send(res, status, { statusCode: status, error: errorName(status), message, ...extra })
  const faultBody = (fault) =>
    fault.body || {
      statusCode: fault.status,
      error: errorName(fault.status),
      message: fault.remote ? `The connected app answered ${fault.status}` : `Truto answered ${fault.status}`,
      ...(fault.remote ? { truto_is_remote_error: true } : {}),
    }

  // One page of `list`, with Truto's next_cursor (openapi.yml /proxy/{resource}).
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

    // DELETE /integrated-account/{id}: 404 "Integrated account not found" for an unknown id; 200 { id }.
    const deletePath = url.pathname.match(/^\/integrated-account\/([^/]+)$/)
    if (deletePath && req.method === 'DELETE') {
      const account = findAccount(deletePath[1])
      if (!account) return refuse(res, 404, 'Integrated account not found')
      state.accounts = state.accounts.filter((a) => a !== account)
      return send(res, 200, { id: account.id })
    }

    const proxy = url.pathname.match(/^\/proxy\/([^/]+)(?:\/([^/]+))?$/)
    if (!proxy) return refuse(res, 404, 'Not Found')
    const [, resource, recordId] = proxy
    const accountId = url.searchParams.get('integrated_account_id')
    if (!accountId) return refuse(res, 400, 'integrated_account_id is required')
    const account = findAccount(accountId)
    if (!account) return refuse(res, 404, 'Integrated account not found')
    // A paused account: 401 integrated_account_needs_reauth (Google guide, error table).
    if (account.status === 'needs_reauth') {
      return send(res, 401, { statusCode: 401, error: 'Unauthorized', message: 'The integrated account needs to be reconnected.', truto_error_code: 'integrated_account_needs_reauth' })
    }
    const method =
      req.method === 'GET' ? (recordId ? 'get' : 'list') : req.method === 'POST' && !recordId ? 'create' : req.method === 'PATCH' && recordId ? 'update' : req.method === 'DELETE' && recordId ? 'delete' : null
    const integration = account.integration.name
    if (!RESOURCES[integration]?.[resource]?.includes(method)) return refuse(res, 400, `Method ${method} is not defined for resource ${resource}`)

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
    // The connected app's own error, as Truto passes it on.
    const appError = (status, payload) => answer(status, { ...payload, truto_is_remote_error: true })

    if (integration === 'hubspot') return hubspot({ account, resource, recordId, method, url, body, answer, appError })

    // Google: Truto's Google app allows GOOGLE_FREE_CALLS weighted calls on
    // the free plan, then answers 429 truto_app_call_limit. Only 2xx answers count.
    const weight = googleWeight(resource, method)
    if (state.googleCalls + weight > googleCallLimit) {
      return answer(429, {
        statusCode: 429,
        error: 'Too Many Requests',
        message: 'The free calls on Truto\'s Google app are used.',
        truto_error_code: 'truto_app_call_limit',
        truto_app_label: account.integration.label,
        limit_key: 'truto_app_calls',
        limit: googleCallLimit,
      })
    }
    // A scope the user unticked on Google's consent screen: 403 with
    // refusal_basis scopes_missing (Google guide, "Scopes").
    if (account.missingScopes?.length) {
      return appError(403, {
        statusCode: 403,
        error: 'Forbidden',
        message: 'Request had insufficient authentication scopes.',
        truto_error_insight: { forbidden_error: { value: { refusal_basis: 'scopes_missing', missing_scopes: account.missingScopes } } },
      })
    }
    const ok = (payload) => {
      state.googleCalls += weight
      return answer(200, payload)
    }
    const data = account.data
    if (resource === 'oauth_user_info') return ok({ result: [data.user], next_cursor: null })
    if (integration === 'gmail' && resource === 'messages') {
      if (method === 'list') {
        // Gmail lists newest first, ids and threadIds only (gmail_list_emails).
        const q = url.searchParams.get('q') || ''
        const days = Number(q.match(/newer_than:(\d+)d/)?.[1] || 0)
        const left = [...q.matchAll(/-category:(\w+)/g)].map((m) => `CATEGORY_${m[1].toUpperCase()}`)
        const listed = data.messages
          .filter((m) => !days || Number(m.internalDate) >= now() - days * 86_400_000)
          .filter((m) => !m.labelIds.some((l) => left.includes(l)))
          .map((m) => ({ id: m.id, threadId: m.threadId }))
        return ok(page(url, listed))
      }
      const found = data.messages.find((m) => m.id === recordId)
      // Gmail's own 404 for an unknown id.
      if (!found) return appError(404, { error: { code: 404, message: 'Requested entity was not found.', status: 'NOT_FOUND' } })
      const format = url.searchParams.get('format')
      if (format && !['full', 'metadata', 'minimal', 'raw'].includes(format)) {
        return appError(400, { error: { code: 400, message: `Invalid value at 'format' (${format})`, status: 'INVALID_ARGUMENT' } })
      }
      return ok(format === 'metadata' ? { ...found, payload: { headers: found.payload.headers } } : found)
    }
    if (integration === 'googlecalendar' && resource === 'events') {
      // calendar_list_events needs calendar_id (catalog page).
      const calendarId = url.searchParams.get('calendar_id')
      if (!calendarId) return refuse(res, 400, 'calendar_id is required')
      if (calendarId !== 'primary') return appError(404, { error: { code: 404, message: 'Not Found' } })
      const min = url.searchParams.get('timeMin')
      const max = url.searchParams.get('timeMax')
      if (method === 'get') {
        const found = data.events.find((e) => e.id === recordId)
        return found ? ok(found) : appError(404, { error: { code: 404, message: 'Not Found' } })
      }
      const listed = data.events.filter((e) => (!min || e.end.dateTime > min) && (!max || e.start.dateTime < max))
      // orderBy=startTime lists oldest first, as Google does.
      if (url.searchParams.get('orderBy') === 'startTime') listed.sort((a, b) => (a.start.dateTime < b.start.dateTime ? -1 : a.start.dateTime > b.start.dateTime ? 1 : 0))
      return ok(page(url, listed))
    }
    return ok({ result: data[resource] || [], next_cursor: null })
  })

  // HubSpot's CRM objects API, as the Proxy API passes it on.
  function hubspot({ account, resource, recordId, method, url, body, answer, appError }) {
    const data = account.data
    const hubspotError = (status, category, message) => appError(status, { status: 'error', message, category, correlationId: '00000000-0000-0000-0000-000000000000' })
    const needs = (scope) => {
      if (account.scopes?.includes(scope)) return false
      // (developers.hubspot.com/docs/api/error-handling: 403 MISSING_SCOPES)
      hubspotError(403, 'MISSING_SCOPES', 'This app hasn\'t been granted all required scopes to make this call.')
      return true
    }
    // HubSpot returns only the properties asked for, and associations only when named.
    const view = (record) => {
      const wanted = (url.searchParams.get('properties') || '').split(',').filter(Boolean)
      const properties = wanted.length ? Object.fromEntries(wanted.map((p) => [p, record.properties[p] ?? null])) : { ...record.properties }
      const out = { id: record.id, properties: { ...properties, hs_object_id: record.id }, createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', archived: false }
      const assoc = (url.searchParams.get('associations') || '').split(',').filter(Boolean)
      const kept = Object.fromEntries(assoc.filter((a) => record.associations?.[a]).map((a) => [a, record.associations[a]]))
      if (Object.keys(kept).length) out.associations = kept
      return out
    }

    if (resource === 'pipelines') {
      // list_all_hub_spot_pipelines needs object_type, and lists id, label and
      // displayOrder; the stages come with get (catalog page).
      const objectType = url.searchParams.get('object_type')
      if (!objectType) return answer(400, { statusCode: 400, error: 'Bad Request', message: 'object_type is required' })
      if (objectType !== 'deals') return answer(200, { result: [], next_cursor: null })
      if (method === 'list') return answer(200, { result: data.pipelines.map(({ stages: _stages, ...p }) => p), next_cursor: null })
      const found = data.pipelines.find((p) => p.id === recordId)
      return found ? answer(200, found) : hubspotError(404, 'OBJECT_NOT_FOUND', 'Pipeline not found')
    }
    const records = data[resource] || []
    if (method === 'list') {
      // HubSpot's list pages hold at most 100 records.
      if (Number(url.searchParams.get('limit')) > 100) return hubspotError(400, 'VALIDATION_ERROR', 'limit must be 100 or less')
      const listed = page(url, records)
      return answer(200, { ...listed, result: listed.result.map(view) })
    }
    if (method === 'get') {
      const found = records.find((r) => r.id === recordId)
      return found ? answer(200, view(found)) : hubspotError(404, 'OBJECT_NOT_FOUND', 'Object not found.  objectId are usually numeric.')
    }
    if (method === 'create' && resource === 'contacts') {
      if (needs('crm.objects.contacts.write')) return
      const email = String(body?.properties?.email || '').toLowerCase()
      if (!email) return hubspotError(400, 'VALIDATION_ERROR', 'Property values were not valid: email is required')
      // HubSpot keeps one contact per email: 409 CONFLICT names the existing one.
      const existing = records.find((r) => String(r.properties.email).toLowerCase() === email)
      if (existing) return hubspotError(409, 'CONFLICT', `Contact already exists. Existing ID: ${existing.id}`)
      const record = { id: String(9001 + state.nextId++), properties: { firstname: '', lastname: '', company: '', jobtitle: '', ...body.properties, email } }
      data.contacts.push(record)
      return answer(201, view(record))
    }
    if (method === 'create' && resource === 'notes') {
      // A note needs hs_timestamp, and each association a HUBSPOT_DEFINED type:
      // 202 note to contact, 214 note to deal (associations v4 type ids).
      if (!body?.properties?.hs_timestamp) return hubspotError(400, 'VALIDATION_ERROR', 'Property values were not valid: hs_timestamp is required')
      for (const a of body.associations || []) {
        const type = a?.types?.[0]
        const kind = type?.associationTypeId === 202 ? 'contacts' : type?.associationTypeId === 214 ? 'deals' : null
        if (type?.associationCategory !== 'HUBSPOT_DEFINED' || !kind) return hubspotError(400, 'VALIDATION_ERROR', `Invalid association type ${type?.associationTypeId} for note`)
        if (needs(kind === 'contacts' ? 'crm.objects.contacts.write' : 'crm.objects.deals.write')) return
        if (!data[kind].some((r) => r.id === String(a?.to?.id))) return hubspotError(400, 'VALIDATION_ERROR', `No ${kind.slice(0, -1)} with ID ${a?.to?.id} exists`)
      }
      const note = { id: String(7001 + state.nextId++), properties: { hs_note_body: body.properties.hs_note_body || '', hs_timestamp: body.properties.hs_timestamp }, associations: body.associations }
      data.notes.push(note)
      return answer(201, { id: note.id, properties: { ...note.properties, hs_object_id: note.id }, createdAt: new Date(now()).toISOString(), archived: false })
    }
    if (method === 'update' && resource === 'deals') {
      if (needs('crm.objects.deals.write')) return
      const deal = records.find((r) => r.id === recordId)
      if (!deal) return hubspotError(404, 'OBJECT_NOT_FOUND', 'Object not found.  objectId are usually numeric.')
      const stage = body?.properties?.dealstage
      if (stage !== undefined) {
        // A stage must belong to the deal's pipeline (HubSpot's deals guide: "dealstage ... in the pipeline").
        const pipeline = data.pipelines.find((p) => p.id === (body.properties.pipeline || deal.properties.pipeline))
        if (!pipeline?.stages.some((s) => s.id === stage)) {
          return hubspotError(400, 'VALIDATION_ERROR', `Property values were not valid: ${stage} is not a valid deal stage for pipeline ${deal.properties.pipeline}`)
        }
      }
      deal.properties = { ...deal.properties, ...body.properties }
      return answer(200, view(deal))
    }
    return hubspotError(400, 'VALIDATION_ERROR', `Unsupported ${method} on ${resource}`)
  }

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  return {
    url: baseUrl,
    state,
    // For `npm run demo`: puts one app's sample account back, as if connected again.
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

function publicAccount({ data: _data, scopes: _scopes, missingScopes: _missing, ...rest }) {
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
