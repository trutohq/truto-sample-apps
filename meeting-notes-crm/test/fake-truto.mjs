// A stand-in for api.truto.one, for the tests and `npm run demo`. It serves
// the sales rep's Google Calendar, HubSpot and Salesforce through the Proxy
// API, and refuses what the real API and the apps behind it refuse. Each rule
// names where it comes from:
// - Truto's API: truto.one/docs (api-reference; openapi.yml for /link-token,
//   /integrated-account and /proxy), its Google guide
//   (truto.one/docs/guides/integrations/google) for the Google app's limits,
//   and the repository's AGENTS.md for the unified API's 402.
// - The resources each app has: truto.one/integrations/detail/{googlecalendar,hubspot,salesforce}.
// - HubSpot's own errors: developers.hubspot.com/docs/api/error-handling and the CRM object guides.
// - Salesforce's own errors: developer.salesforce.com/docs/atlas.en-us.api_rest.meta
//   (errorcodes, "Status Codes and Error Responses").
//
// Copied from ai-native-crm/test/fake-truto.mjs (each sample stands alone),
// without Gmail, with Salesforce added.
import { createServer } from 'node:http'
import { seedAccounts, seedAccount } from './seed.mjs'

export const VALID_TOKEN = 'test-api-token'
// Truto's free plan: 2,500 weighted calls on its Google app, once (Google guide, "Free limits").
export const GOOGLE_FREE_CALLS = 2500

// The Proxy resources and methods each app has (integration catalog pages).
const RESOURCES = {
  hubspot: { contacts: ['list', 'get', 'create'], companies: ['list', 'get'], deals: ['list', 'get', 'update'], pipelines: ['list', 'get'], notes: ['list', 'get', 'create'] },
  salesforce: { query: ['list'], opportunities: ['list', 'get', 'update'], contacts: ['list', 'get', 'create'], accounts: ['list', 'get'] },
  googlecalendar: { events: ['list', 'get'], calendars: ['list'], oauth_user_info: ['list'] },
}

export async function startFakeTruto({
  accounts,
  now = () => Date.now(),
  // Which CRM the sample tenant has: 'hubspot', 'salesforce', 'both' or 'none'.
  crm = 'hubspot',
  pageSize = 100,
  // Paths that answer the app's 429 once, with Retry-After: 1.
  rateLimitOnce = [],
  // Failures on purpose: [{ path, method, status, remote, times, drop, hang, body, headers }].
  // `times` answers (default 1; Infinity for a lasting outage). `remote: true`
  // marks the error as the connected app's (`truto_is_remote_error`).
  faults = [],
  // Every answer waits this long first (a slow Truto or app).
  delayMs = 0,
  googleCallLimit = GOOGLE_FREE_CALLS,
  port = 0,
} = {}) {
  const state = {
    accounts: accounts || seedAccounts({ now: now(), crm }),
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
    if (status === 204) {
      res.writeHead(204, headers)
      return res.end()
    }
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
    // With no token at all Truto names it: truto_error_code api_key_missing.
    if (!req.headers.authorization) return refuse(res, 401, 'API key is missing', { truto_error_code: 'api_key_missing' })
    if (req.headers.authorization !== `Bearer ${VALID_TOKEN}`) return refuse(res, 401, 'Unauthorized')

    // The unified APIs need the Pro add-on: 402 unified_add_on_required (AGENTS.md).
    if (url.pathname.startsWith('/unified/')) {
      return refuse(res, 402, 'Unified APIs need the Pro add-on.', { truto_error_code: 'unified_add_on_required' })
    }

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
    const resource = proxy[1]
    const recordId = proxy[2] === undefined ? undefined : decodeURIComponent(proxy[2])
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
    if (integration === 'salesforce') return salesforce({ account, resource, recordId, method, url, body, answer, appError })

    // Google: Truto's Google app allows GOOGLE_FREE_CALLS weighted calls on
    // the free plan, then answers 429 truto_app_call_limit. Only 2xx answers count.
    if (state.googleCalls + 1 > googleCallLimit) {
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
      state.googleCalls += 1
      return answer(200, payload)
    }
    const data = account.data
    if (resource === 'oauth_user_info') return ok({ result: [data.user], next_cursor: null })
    if (resource === 'events') {
      // calendar_list_events needs calendar_id (catalog page).
      const calendarId = url.searchParams.get('calendar_id')
      if (!calendarId) return refuse(res, 400, 'calendar_id is required')
      if (calendarId !== 'primary') return appError(404, { error: { code: 404, message: 'Not Found' } })
      if (method === 'get') {
        const found = data.events.find((e) => e.id === recordId)
        return found ? ok(found) : appError(404, { error: { code: 404, message: 'Not Found' } })
      }
      const min = url.searchParams.get('timeMin')
      const max = url.searchParams.get('timeMax')
      // Google needs orderBy=startTime to come with singleEvents=true.
      if (url.searchParams.get('orderBy') === 'startTime' && url.searchParams.get('singleEvents') !== 'true') {
        return appError(400, { error: { code: 400, message: 'The requested ordering is not available for the particular query.', status: 'INVALID_ARGUMENT' } })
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
      // list_all_hub_spot_pipelines needs object_type (catalog page).
      const objectType = url.searchParams.get('object_type')
      if (!objectType) return answer(400, { statusCode: 400, error: 'Bad Request', message: 'object_type is required' })
      if (objectType !== 'deals') return answer(200, { result: [], next_cursor: null })
      if (method === 'list') return answer(200, { result: data.pipelines, next_cursor: null })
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
      // Each association needs a HUBSPOT_DEFINED type: 4 is contact to deal
      // (associations v4 type ids), and the deal must exist.
      const dealIds = []
      for (const a of body.associations || []) {
        const type = a?.types?.[0]
        if (type?.associationCategory !== 'HUBSPOT_DEFINED' || type?.associationTypeId !== 4) return hubspotError(400, 'VALIDATION_ERROR', `Invalid association type ${type?.associationTypeId} for contact`)
        if (!data.deals.some((d) => d.id === String(a?.to?.id))) return hubspotError(400, 'VALIDATION_ERROR', `No deal with ID ${a?.to?.id} exists`)
        dealIds.push(String(a.to.id))
      }
      const record = {
        id: String(9001 + state.nextId++),
        properties: { firstname: '', lastname: '', ...body.properties, email },
        associations: { deals: { results: dealIds.map((id) => ({ id, type: 'contact_to_deal' })) } },
      }
      data.contacts.push(record)
      for (const id of dealIds) {
        const deal = data.deals.find((d) => d.id === id)
        deal.associations.contacts.results.push({ id: record.id, type: 'deal_to_contact' })
      }
      return answer(201, view(record))
    }
    if (method === 'update' && resource === 'deals') {
      if (needs('crm.objects.deals.write')) return
      const deal = records.find((r) => r.id === recordId)
      if (!deal) return hubspotError(404, 'OBJECT_NOT_FOUND', 'Object not found.  objectId are usually numeric.')
      const props = body?.properties || {}
      const stage = props.dealstage
      if (stage !== undefined) {
        // A stage must belong to the deal's pipeline (HubSpot's deals guide: "dealstage ... in the pipeline").
        const pipeline = data.pipelines.find((p) => p.id === (props.pipeline || deal.properties.pipeline))
        if (!pipeline?.stages.some((s) => s.id === stage)) {
          return hubspotError(400, 'VALIDATION_ERROR', `Property values were not valid: ${stage} is not a valid deal stage for pipeline ${deal.properties.pipeline}`)
        }
      }
      // A number property refuses text, and a date property a value that is not a date.
      if (props.amount !== undefined && props.amount !== '' && !Number.isFinite(Number(props.amount))) {
        return hubspotError(400, 'VALIDATION_ERROR', `Property values were not valid: ${props.amount} was not a valid number`)
      }
      if (props.closedate !== undefined && props.closedate !== '' && Number.isNaN(Date.parse(props.closedate))) {
        return hubspotError(400, 'VALIDATION_ERROR', `Property values were not valid: ${props.closedate} was not a valid date`)
      }
      deal.properties = { ...deal.properties, ...props, hs_lastmodifieddate: new Date(now()).toISOString() }
      return answer(200, view(deal))
    }
    return hubspotError(400, 'VALIDATION_ERROR', `Unsupported ${method} on ${resource}`)
  }

  // Salesforce's REST API, as the Proxy API passes it on. Salesforce answers
  // errors as [{ message, errorCode, fields }]; Truto passes them on marked
  // as the app's.
  function salesforce({ resource, account, recordId, method, url, body, answer, appError }) {
    const data = account.data
    const sfError = (status, errorCode, message, fields = []) => appError(status, { message, errorCode, errors: [{ message, errorCode, fields }] })

    if (resource === 'query') {
      const q = url.searchParams.get('q')
      if (!q) return sfError(400, 'MALFORMED_QUERY', 'A query string is required')
      const parsed = runSoql(q, data)
      if (parsed.error) return sfError(400, parsed.error.code, parsed.error.message)
      return answer(200, page(url, parsed.records))
    }
    const table = { opportunities: data.opportunities, contacts: data.contacts, accounts: data.accounts }[resource]
    if (method === 'list') return answer(200, page(url, table))
    if (method === 'get') {
      const found = table.find((r) => r.Id === recordId)
      return found ? answer(200, found) : sfError(404, 'NOT_FOUND', 'The requested resource does not exist')
    }
    if (method === 'update' && resource === 'opportunities') {
      const opp = table.find((r) => r.Id === recordId)
      if (!opp) return sfError(404, 'NOT_FOUND', 'The requested resource does not exist')
      const known = new Set(['Name', 'StageName', 'Amount', 'CloseDate', 'NextStep'])
      for (const field of Object.keys(body || {})) {
        if (!known.has(field)) return sfError(400, 'INVALID_FIELD', `No such column '${field}' on sobject of type Opportunity`)
      }
      // StageName is a restricted picklist of the active stages.
      if ('StageName' in body && !data.stages.some((s) => s.IsActive && s.ApiName === body.StageName)) {
        return sfError(400, 'INVALID_OR_NULL_FOR_RESTRICTED_PICKLIST', `Stage: bad value for restricted picklist field: ${body.StageName}`, ['StageName'])
      }
      if ('Amount' in body && body.Amount !== null && typeof body.Amount !== 'number') {
        return sfError(400, 'JSON_PARSER_ERROR', `Cannot deserialize instance of currency from VALUE_STRING value ${body.Amount}`)
      }
      // A date field takes "YYYY-MM-DD" only.
      if ('CloseDate' in body && !/^\d{4}-\d{2}-\d{2}$/.test(String(body.CloseDate))) {
        return sfError(400, 'JSON_PARSER_ERROR', `Cannot deserialize instance of date from VALUE_STRING value ${body.CloseDate}`)
      }
      if ('NextStep' in body && String(body.NextStep ?? '').length > 255) {
        return sfError(400, 'STRING_TOO_LONG', 'Next Step: data value too large', ['NextStep'])
      }
      Object.assign(opp, body, { LastModifiedDate: new Date(now()).toISOString().replace('Z', '+0000') })
      return answer(204, null)
    }
    if (method === 'create' && resource === 'contacts') {
      if (!body?.LastName) return sfError(400, 'REQUIRED_FIELD_MISSING', 'Required fields are missing: [LastName]', ['LastName'])
      if (body.AccountId && !data.accounts.some((a) => a.Id === body.AccountId)) {
        return sfError(400, 'INVALID_CROSS_REFERENCE_KEY', `Account ID: id value of incorrect type: ${body.AccountId}`, ['AccountId'])
      }
      const id = `003A${String(9000 + state.nextId++).padStart(11, '0')}AAA`
      data.contacts.push({ attributes: { type: 'Contact' }, Id: id, FirstName: body.FirstName || null, LastName: body.LastName, Email: body.Email || null, AccountId: body.AccountId || null })
      return answer(201, { id, success: true, errors: [] })
    }
    return sfError(400, 'METHOD_NOT_ALLOWED', `Unsupported ${method} on ${resource}`)
  }

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  return {
    url: baseUrl,
    state,
    // For `npm run demo`: puts one app's sample account back, as if connected again.
    restore: (integration) => {
      if (state.accounts.some((a) => a.integration?.name === integration)) return false
      const fresh = seedAccount(integration, now())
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

// Just enough SOQL for the queries the app sends: SELECT fields (with
// Account.Name style lookups) FROM one object, an optional WHERE of
// `Field != null` or `Field = true`, and ORDER BY one field.
const SOQL_TABLES = { Opportunity: 'opportunities', Contact: 'contacts', Account: 'accounts', OpportunityStage: 'stages' }
export function runSoql(q, data) {
  const m = q.trim().match(/^SELECT\s+(.+?)\s+FROM\s+(\w+)(?:\s+WHERE\s+(.+?))?(?:\s+ORDER\s+BY\s+(\w+)(?:\s+(ASC|DESC))?)?$/i)
  if (!m) return { error: { code: 'MALFORMED_QUERY', message: `unexpected token in: ${q}` } }
  const [, select, object, where, orderBy, direction] = m
  const tableName = SOQL_TABLES[object]
  if (!tableName) return { error: { code: 'INVALID_TYPE', message: `sObject type '${object}' is not supported.` } }
  let rows = [...data[tableName]]
  if (where) {
    const cond = where.match(/^(\w+)\s*(!=|=)\s*(null|true|false)$/i)
    if (!cond) return { error: { code: 'MALFORMED_QUERY', message: `unexpected token: ${where}` } }
    const [, field, op, raw] = cond
    const value = raw.toLowerCase() === 'null' ? null : raw.toLowerCase() === 'true'
    rows = rows.filter((r) => (op === '=' ? (r[field] ?? null) === value : (r[field] ?? null) !== value))
  }
  if (orderBy) {
    const dir = direction?.toUpperCase() === 'DESC' ? -1 : 1
    rows.sort((a, b) => (a[orderBy] < b[orderBy] ? -dir : a[orderBy] > b[orderBy] ? dir : 0))
  }
  const fields = select.split(',').map((f) => f.trim())
  const records = []
  for (const row of rows) {
    const out = { attributes: { type: object } }
    for (const field of fields) {
      const [head, sub] = field.split('.')
      if (sub) {
        if (head !== 'Account' || object === 'Account') return { error: { code: 'INVALID_FIELD', message: `Didn't understand relationship '${head}'` } }
        const account = data.accounts.find((a) => a.Id === row.AccountId)
        out.Account = account ? { ...(out.Account || { attributes: { type: 'Account' } }), [sub]: account[sub] ?? null } : null
      } else {
        if (!(field in row)) return { error: { code: 'INVALID_FIELD', message: `No such column '${field}' on entity '${object}'` } }
        out[field] = row[field]
      }
    }
    records.push(out)
  }
  return { records }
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
