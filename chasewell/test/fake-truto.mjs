// A stand-in for api.truto.one, for the tests and `npm run demo`. It refuses
// what the real API and the apps behind it refuse (each rule cites where it
// comes from), so the app is tested against errors a partner can really meet.
import { createServer } from 'node:http'
import { northwindSeed } from './seed.mjs'

export const VALID_TOKEN = 'test-api-token'
const ENV = '05daecaf-4365-42e8-8370-8b8b3a0a4d4e'

export async function startFakeTruto({
  accounts,
  today = new Date().toISOString().slice(0, 10),
  mcpLimit = 3,
  pageSize = 100,
  now = () => Date.now(),
  rateLimitOnce = [],
  // Failures on purpose, for the tests: [{ path, method, status, remote, times, drop, dropAfterWrite, failAfterWrite, hang, body }].
  // `times` answers (default 1; Infinity for a lasting outage). `remote: true`
  // marks the error as the connected app's, as Truto does
  // (truto src/app.ts onError: `truto_is_remote_error`). `drop: true` closes
  // the connection without an answer (a network error). `body` replaces the
  // answer, for example Truto's own plain 500. `hang: true` takes the call
  // and never answers (Truto or the app stuck).
  faults = [],
  // HubSpot note ids that fail: GET /proxy/notes/{id} answers HubSpot's 500,
  // and a batch read lists them in `errors` with a 207.
  failNotes = [],
  port = 0,
} = {}) {
  const state = {
    accounts: accounts || northwindSeed({ today }),
    servers: [],
    calls: [],
    nextId: 1,
    idempotent: new Map(),
    lateAnswers: [],
    finishLate: () => {
      for (const [memo, stored] of state.lateAnswers.splice(0)) state.idempotent.set(memo, stored)
    },
  }
  // The API token sees only its own environment's accounts (truto routers look
  // accounts up with environment_id IN the token's environments). A stand-in
  // account without environment_id is in the token's environment.
  const inEnvironment = (account) => !account.environment_id || account.environment_id === ENV
  const findAccount = (id) => state.accounts.find((a) => a.id === id && inEnvironment(a))
  // Paths that answer 429 once, as an app's rate limit passed on by Truto.
  const limited = new Set(rateLimitOnce)
  const pending = faults.map((f) => ({ times: 1, ...f }))
  const failingNotes = new Set(failNotes.map(String))
  // The next fault for this path, used up by one answer.
  // A fault with `method` meets only calls with that method.
  const takeFault = (path, method) => {
    const fault = pending.find((f) => f.path === path && (!f.method || f.method === method) && f.times > 0)
    if (fault) fault.times--
    return fault
  }
  const faultBody = (fault) =>
    fault.body || {
      statusCode: fault.status,
      error: errorName(fault.status),
      message: fault.remote ? `The connected app answered ${fault.status}` : `Truto answered ${fault.status}`,
      ...(fault.remote ? { truto_is_remote_error: true } : {}),
    }

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers })
    res.end(JSON.stringify(body))
  }
  // http-errors-enhanced's shape, which Truto's app.onError answers with.
  const refuse = (res, status, message) => send(res, status, { statusCode: status, error: errorName(status), message })

  // One page of `list`, with Truto's next_cursor (openapi.yml /proxy/{resource}: "Paginate with next_cursor").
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

    const rateLimited = { statusCode: 429, error: 'Too Many Requests', message: 'Rate limited' }
    // Proxy calls meet the rate limit and faults after the Idempotency-Key check, below.
    if (!url.pathname.startsWith('/proxy/') && limited.delete(url.pathname)) return send(res, 429, rateLimited, { 'Retry-After': '1' })
    if (!url.pathname.startsWith('/proxy/')) {
      const fault = takeFault(url.pathname, req.method)
      if (fault?.hang) return
      if (fault?.drop) return req.socket.destroy()
      if (fault) return send(res, fault.status, faultBody(fault))
    }

    // Every call needs `Authorization: Bearer <API token>` (openapi.yml BearerAuth).
    if (req.headers.authorization !== `Bearer ${VALID_TOKEN}`) return refuse(res, 401, 'Unauthorized')

    if (req.method === 'POST' && url.pathname === '/link-token') {
      // New connection: tenant_id. Reconnect: integrated_account_id and NOT tenant_id (openapi.yml /link-token).
      if (body?.integrated_account_id) {
        if (body.tenant_id) return refuse(res, 400, 'Do not send tenant_id when reauthorizing an integrated account')
        if (!findAccount(body.integrated_account_id)) return refuse(res, 404, 'Integrated account not found')
      } else if (!body?.tenant_id) {
        return refuse(res, 400, 'tenant_id is required')
      }
      return send(res, 201, { link_token: `trtlnk_${ENV}_${'a'.repeat(64)}` })
    }

    if (req.method === 'GET' && url.pathname === '/integrated-account') {
      const tenant = url.searchParams.get('tenant_id')
      return send(res, 200, page(url, state.accounts.filter((a) => inEnvironment(a) && (!tenant || a.tenant_id === tenant)).map(publicAccount)))
    }

    // Deleting an account (truto src/integrated-account/integratedAccountRouter.ts,
    // DELETE /:id): looked up in the token's own environment only, so an unknown
    // id and another environment's account both answer 404 "Integrated account
    // not found". An API token is not limited to one tenant: Truto deletes any
    // account in its environment, whatever its tenant_id, so this does too.
    // The account's MCP servers go with it (mcp_token ON DELETE CASCADE).
    // Answers 200 { id } (openapi.yml DeleteResponse).
    const deletePath = url.pathname.match(/^\/integrated-account\/([^/]+)$/)
    if (deletePath && req.method === 'DELETE') {
      const account = findAccount(deletePath[1])
      if (!account) return refuse(res, 404, 'Integrated account not found')
      state.accounts = state.accounts.filter((a) => a !== account)
      state.servers = state.servers.filter((s) => s.integrated_account_id !== account.id)
      return send(res, 200, { id: account.id })
    }

    const accountPath = url.pathname.match(/^\/integrated-account\/([^/]+)\/mcp(?:\/([^/]+))?$/)
    if (accountPath) {
      const [, accountId, mcpId] = accountPath
      const account = findAccount(accountId)
      if (!account) return refuse(res, 404, 'Integrated account not found')
      if (req.method === 'GET' && !mcpId) {
        return send(res, 200, { result: state.servers.filter((s) => s.integrated_account_id === accountId).map(publicServer), next_cursor: null })
      }
      if (req.method === 'DELETE' && mcpId) {
        const found = state.servers.find((s) => s.id === mcpId && s.integrated_account_id === accountId)
        if (!found) return refuse(res, 404, 'MCP Server not found')
        state.servers = state.servers.filter((s) => s !== found)
        return send(res, 200, { id: mcpId })
      }
      if (req.method === 'POST' && !mcpId) {
        // Rules of POST /integrated-account/:id/mcp (docs: guides/integrated-accounts/mcp-servers).
        if (!body?.name) return refuse(res, 400, 'name is required')
        const count = state.servers.filter((s) => s.integrated_account_id === accountId).length
        if (count >= mcpLimit) return refuse(res, 400, `Maximum of ${mcpLimit} tokens allowed per integrated account. To raise the limit, email support@truto.one.`)
        if (body.expires_at && Date.parse(body.expires_at) <= now() + 60_000) return refuse(res, 400, 'expires_at must be more than 60 seconds in the future')
        const token = `trtmcp_${ENV}_${String(state.nextId).padStart(64, '0')}`
        const created = { id: `mcp-${state.nextId++}`, name: body.name, integrated_account_id: accountId, config: body.config || {}, expires_at: body.expires_at || null, token }
        state.servers.push(created)
        return send(res, 201, { ...publicServer(created), token, url: `${baseUrl}/mcp/${token}` })
      }
    }

    const proxy = url.pathname.match(/^\/proxy\/([^/]+)(?:\/([^/]+))?$/)
    if (proxy) {
      const [, resourceName, recordId] = proxy
      const accountId = url.searchParams.get('integrated_account_id')
      if (!accountId) return refuse(res, 400, 'integrated_account_id is required')
      const account = findAccount(accountId)
      if (!account) return refuse(res, 404, 'Integrated account not found')
      const method = req.method === 'GET' ? (recordId ? 'get' : 'list') : req.method === 'POST' && !recordId ? 'create' : null
      const resource = account.proxy.find((r) => r.resource === resourceName && r.methods.includes(method))
      if (!resource) return refuse(res, 400, `Method ${method} is not defined for resource ${resourceName}`)

      // Idempotency-Key: a retry with the same key, path and account within 24 hours returns the first
      // answer, whatever its status: 4xx, 429 and 5xx are kept too (openapi.yml IdempotencyKey;
      // truto src/common/useIntegratedAccountIdempotencyCache.ts stores c.res for every status).
      const key = req.headers['idempotency-key']
      const memo = key && `${key}|${url.pathname}|${accountId}`
      if (memo && state.idempotent.has(memo)) {
        const first = state.idempotent.get(memo)
        return send(res, first.status, first.body)
      }
      // `dropAfterWrite`: the app is called and writes, but the connection to
      // the caller drops before the answer. Truto stores the answer under its
      // key only once its handler returns, with no lock while it runs
      // (useIntegratedAccountIdempotencyCache.ts), so a retry that comes in
      // meanwhile finds nothing stored. The answer waits in state.lateAnswers
      // until the test calls state.finishLate(), when Truto's handler ends.
      let dropAnswer = false
      // `failAfterWrite`: the app writes, then Truto answers the fault's error
      // (an app that timed out after saving, passed on as a 5xx).
      let failAnswer = null
      const answer = (okStatus, okPayload, headers) => {
        const status = failAnswer ? failAnswer.status : okStatus
        const payload = failAnswer ? faultBody(failAnswer) : okPayload
        if (dropAnswer) {
          if (memo) state.lateAnswers.push([memo, { status, body: payload }])
          return req.socket.destroy()
        }
        if (memo) state.idempotent.set(memo, { status, body: payload })
        return send(res, status, payload, headers)
      }
      // The app's rate limit, passed on by Truto, is an answer like any other.
      if (limited.delete(url.pathname)) return answer(429, rateLimited, { 'Retry-After': '1' })
      // An outage is kept under the key too: a retry with the same key gets the same 5xx.
      const fault = takeFault(url.pathname, req.method)
      if (fault?.hang) return
      if (fault?.drop) return req.socket.destroy()
      if (fault?.dropAfterWrite) dropAnswer = true
      else if (fault?.failAfterWrite) failAnswer = fault
      else if (fault) return answer(fault.status, faultBody(fault))

      const integration = account.integration.name
      if (integration === 'hubspot') return hubspot({ account, resourceName, recordId, method, url, body, answer })
      const records = account.data?.[resourceName] || []
      if (method === 'list') return answer(200, page(url, records))
      if (method === 'get') {
        const found = records.find((r) => String(r.Id ?? r.id) === recordId)
        return found ? answer(200, found) : refuse(res, 404, 'Object Not Found')
      }
    }

    return refuse(res, 404, 'Not Found')
  })

  // HubSpot's CRM objects API, as the Proxy API passes it on.
  function hubspot({ account, resourceName, recordId, method, url, body, answer }) {
    const data = account.data
    // HubSpot returns only the properties asked for (contacts: email, firstname,
    // lastname by default; notes: none of the note's own fields), plus the
    // associations only when `associations` names them.
    // (developers.hubspot.com/docs/api-reference/2026-03/crm/activities/notes/guide.md, "Retrieve notes")
    const pick = (record, defaults) => {
      const wanted = (url.searchParams.get('properties') || defaults).split(',').filter(Boolean)
      const properties = Object.fromEntries(wanted.filter((p) => p in record.properties).map((p) => [p, record.properties[p]]))
      const out = { id: record.id, properties: { ...properties, hs_object_id: record.id }, createdAt: record.createdAt || '2026-01-01T00:00:00.000Z', archived: false }
      const assoc = (url.searchParams.get('associations') || '').split(',').filter(Boolean)
      if (resourceName === 'contacts' && assoc.includes('notes')) {
        const ids = data.notes.filter((n) => n.associations?.contacts?.results?.some((r) => r.id === record.id)).map((n) => ({ id: n.id, type: 'contact_to_note' }))
        if (ids.length) out.associations = { notes: { results: ids } }
      }
      if (resourceName === 'notes' && assoc.includes('contacts') && record.associations?.contacts) out.associations = record.associations
      return out
    }
    const defaults = resourceName === 'contacts' ? 'email,firstname,lastname' : ''
    const records = data[resourceName] || []

    if (method === 'list') {
      const listed = page(url, records)
      return answer(200, { ...listed, result: listed.result.map((r) => pick(r, defaults)) })
    }
    // Batch read of notes (POST /crm/v3/objects/notes/batch/read, which Truto's
    // HubSpot names notes-batch-read): { properties, inputs: [{ id }] }, at most
    // 100 inputs. Ids it cannot read go in `errors` and the status is 207.
    // (developers.hubspot.com/docs/api-reference/crm-notes-v3/batch/post-crm-v3-objects-notes-batch-read)
    if (resourceName === 'notes-batch-read' && method === 'create') {
      const inputs = body?.inputs
      // HubSpot's refusals, which Truto passes on marked as the app's.
      if (!Array.isArray(inputs) || inputs.length === 0) {
        return answer(400, { status: 'error', message: 'Invalid input JSON: inputs is required', category: 'VALIDATION_ERROR', truto_is_remote_error: true })
      }
      if (inputs.length > 100) {
        return answer(400, { status: 'error', message: `Batch input size (${inputs.length}) exceeds the limit of 100`, category: 'VALIDATION_ERROR', truto_is_remote_error: true })
      }
      const wanted = Array.isArray(body.properties) ? body.properties : []
      const results = []
      const missing = []
      for (const { id } of inputs) {
        const note = data.notes.find((n) => n.id === String(id))
        if (!note || failingNotes.has(String(id))) {
          missing.push(String(id))
          continue
        }
        const properties = Object.fromEntries(wanted.filter((p) => p in note.properties).map((p) => [p, note.properties[p]]))
        results.push({ id: note.id, properties: { ...properties, hs_object_id: note.id }, createdAt: note.createdAt || '2026-01-01T00:00:00.000Z', archived: false })
      }
      const at = new Date(now()).toISOString()
      if (!missing.length) return answer(200, { status: 'COMPLETE', results, startedAt: at, completedAt: at })
      return answer(207, {
        status: 'COMPLETE',
        results,
        numErrors: 1,
        errors: [{ status: 'error', category: 'OBJECT_NOT_FOUND', message: 'Could not get some NOTE objects, they may be deleted or not exist.', context: { ids: missing } }],
        startedAt: at,
        completedAt: at,
      })
    }
    if (method === 'get') {
      if (resourceName === 'notes' && failingNotes.has(recordId)) {
        return answer(500, { statusCode: 500, error: 'Internal Server Error', message: 'internal error', truto_is_remote_error: true })
      }
      const found = records.find((r) => r.id === recordId)
      if (!found) return answer(404, { status: 'error', message: 'Object not found.  objectId are usually numeric.', category: 'OBJECT_NOT_FOUND' })
      return answer(200, pick(found, defaults))
    }
    if (method === 'create' && resourceName === 'notes') {
      // Creating a note on a contact needs crm.objects.contacts.write; HubSpot answers 403 MISSING_SCOPES
      // (notes guide, "Scope requirements"; developers.hubspot.com/docs/api/error-handling).
      if (!account.scopes?.includes('crm.objects.contacts.write')) {
        return answer(403, {
          status: 'error',
          message: 'This app hasn\'t been granted all required scopes to make this call. Read more about required scopes here: https://developers.hubspot.com/scopes.',
          category: 'MISSING_SCOPES',
          errors: [{ message: 'One or more of the following scopes are required.', context: { requiredGranularScopes: ['crm.objects.contacts.write'] } }],
        })
      }
      // The create body: properties (hs_timestamp is required) and associations (create-note.md, SimplePublicObjectInputForCreate).
      if (!body?.properties?.hs_timestamp) {
        return answer(400, { status: 'error', message: 'Property values were not valid: [{"isValid":false,"message":"hs_timestamp is required","error":"REQUIRED_FIELD","name":"hs_timestamp"}]', category: 'VALIDATION_ERROR' })
      }
      for (const association of body.associations || []) {
        const type = association?.types?.[0]
        if (type?.associationCategory !== 'HUBSPOT_DEFINED' || type?.associationTypeId !== 202) {
          return answer(400, { status: 'error', message: `Invalid association type ${type?.associationTypeId} for note to contact`, category: 'VALIDATION_ERROR' })
        }
        if (!data.contacts.some((c) => c.id === String(association?.to?.id))) {
          return answer(400, { status: 'error', message: `No contact with ID ${association?.to?.id} exists`, category: 'VALIDATION_ERROR' })
        }
      }
      const note = {
        id: String(Math.max(9000, ...data.notes.map((n) => Number(n.id))) + 1),
        properties: { hs_note_body: body.properties.hs_note_body || '', hs_timestamp: body.properties.hs_timestamp },
        associations: { contacts: { results: (body.associations || []).map((a) => ({ id: String(a.to.id), type: 'note_to_contact' })) } },
        createdAt: new Date(now()).toISOString(),
      }
      data.notes.push(note)
      return answer(201, { id: note.id, properties: { ...note.properties, hs_object_id: note.id }, createdAt: note.createdAt, updatedAt: note.createdAt, archived: false })
    }
    return answer(400, { status: 'error', message: `Unsupported ${method} on ${resourceName}`, category: 'VALIDATION_ERROR' })
  }

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  return {
    url: baseUrl,
    state,
    // For `npm run demo`: puts the sample account of one app back, with fresh
    // sample data, as if it had been connected again. Not a Truto call.
    restore: (integration) => {
      if (state.accounts.some((a) => a.integration?.name === integration)) return false
      const seed = northwindSeed({ today }).find((a) => a.integration.name === integration)
      if (!seed) return false
      state.accounts.push(seed)
      return true
    },
    close: () =>
      new Promise((resolve) => {
        server.close(resolve)
        // Calls left hanging on purpose end here.
        server.closeAllConnections()
      }),
  }
}

function publicAccount({ proxy, data, scopes, ...rest }) {
  return rest
}

function publicServer({ token, ...rest }) {
  return rest
}

function errorName(status) {
  return (
    {
      400: 'Bad Request',
      401: 'Unauthorized',
      402: 'Payment Required',
      404: 'Not Found',
      429: 'Too Many Requests',
      500: 'Internal Server Error',
      502: 'Bad Gateway',
      503: 'Service Unavailable',
      504: 'Gateway Timeout',
    }[status] || 'Error'
  )
}
