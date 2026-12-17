// A stand-in for api.truto.one, for the tests and `npm run demo`. It refuses
// what the real API and the apps behind it refuse (each rule says where it
// comes from), so the app is tested against errors a partner can really meet.
import { createServer } from 'node:http'
import { analystSeed } from './seed.mjs'

export const VALID_TOKEN = 'test-api-token'
const ENV = '05daecaf-4365-42e8-8370-8b8b3a0a4d4e'

// HubSpot's CRM objects API returns only these properties unless the call
// names others in `properties`, and associations only when `associations`
// names them. (developers.hubspot.com/docs/api/crm/deals, "Retrieve deals":
// "By default, the following properties will be returned: dealname, amount,
// closedate, pipeline, dealstage, createdate, hs_lastmodifieddate,
// hs_object_id"; developers.hubspot.com/docs/api/crm/companies: name, domain,
// createdate, hs_lastmodifieddate, hs_object_id.)
export const HUBSPOT_DEFAULT_PROPERTIES = {
  deals: ['dealname', 'amount', 'closedate', 'pipeline', 'dealstage', 'createdate', 'hs_lastmodifieddate', 'hs_object_id'],
  companies: ['name', 'domain', 'createdate', 'hs_lastmodifieddate', 'hs_object_id'],
}

export async function startFakeTruto({
  accounts,
  today = new Date().toISOString().slice(0, 10),
  pageSize = 100,
  // Paths that answer the app's 429 once (with Retry-After: 1).
  rateLimitOnce = [],
  // Failures on purpose: [{ path, method, status, remote, times, drop, hang, body, headers }].
  // `times` answers (default 1; Infinity for a lasting outage). `remote: true`
  // marks the error as the connected app's, as Truto does
  // (truto src/app.ts onError: `truto_is_remote_error`). `drop: true` closes
  // the connection without an answer. `body` replaces the answer.
  faults = [],
  port = 0,
} = {}) {
  const state = { accounts: accounts || analystSeed({ today }), calls: [] }
  const inEnvironment = (account) => !account.environment_id || account.environment_id === ENV
  const findAccount = (id) => state.accounts.find((a) => a.id === id && inEnvironment(a))
  const limited = new Set(rateLimitOnce)
  const pending = faults.map((f) => ({ times: 1, ...f }))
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
  // An error from the app itself, passed on by Truto.
  const appRefuses = (res, status, body) => send(res, status, { ...body, truto_is_remote_error: true })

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

    const fault = takeFault(url.pathname, req.method)
    if (fault?.hang) return
    if (fault?.drop) return req.socket.destroy()

    // Every call needs `Authorization: Bearer <API token>` (openapi.yml BearerAuth).
    // A fault on a path stands for what happens after that check.
    if (req.headers.authorization !== `Bearer ${VALID_TOKEN}`) return refuse(res, 401, 'Unauthorized')
    if (fault) return send(res, fault.status, faultBody(fault), fault.headers || {})
    // The app's rate limit, passed on by Truto (truto-api-conventions: 429 with truto_is_remote_error).
    if (limited.delete(url.pathname)) {
      return send(res, 429, { statusCode: 429, error: 'Too Many Requests', message: 'Rate limited', truto_is_remote_error: true }, { 'Retry-After': '1' })
    }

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

    const proxy = url.pathname.match(/^\/proxy\/([^/]+)(?:\/([^/]+))?$/)
    if (proxy) {
      const [, resourceName, recordId] = proxy
      const accountId = url.searchParams.get('integrated_account_id')
      // integrated_account_id is required on every proxy call (truto-api-conventions, Proxy API URL Pattern).
      if (!accountId) return refuse(res, 400, 'integrated_account_id is required')
      const account = findAccount(accountId)
      if (!account) return refuse(res, 404, 'Integrated account not found')
      const method = req.method === 'GET' ? (recordId ? 'get' : 'list') : req.method === 'POST' && !recordId ? 'create' : req.method === 'PATCH' ? 'update' : req.method === 'DELETE' ? 'delete' : null
      const resource = account.proxy.find((r) => r.resource === resourceName && r.methods.includes(method))
      if (!resource) return refuse(res, 400, `Method ${method} is not defined for resource ${resourceName}`)
      // This stand-in serves reads only; a write would reach the app.
      if (method !== 'list' && method !== 'get') return refuse(res, 405, `The stand-in does not take ${req.method} on ${resourceName}`)
      const app = account.integration.name
      if (app === 'hubspot') return hubspot(res, account, resourceName, url)
      if (app === 'stripe') return stripe(res, account, resourceName, url)
      return send(res, 200, page(url, account.data?.[resourceName] || []))
    }

    return refuse(res, 404, 'Not Found')
  })

  function hubspot(res, account, resourceName, url) {
    const data = account.data
    if (resourceName === 'pipelines') {
      // Truto's HubSpot pipelines resource needs the object type
      // (truto.one/integrations/detail/hubspot, list_all_hub_spot_pipelines: "Required: object_type").
      const objectType = url.searchParams.get('object_type')
      if (!objectType) return refuse(res, 400, 'object_type is required')
      return send(res, 200, page(url, objectType === 'deals' ? data.pipelines : []))
    }
    // HubSpot's own limit: at most 100 records a page (developers.hubspot.com/docs/api/crm/deals, `limit`: "The maximum number of results to display per page", max 100).
    const limit = Number(url.searchParams.get('limit') || 10)
    if (limit > 100) {
      return appRefuses(res, 400, { status: 'error', message: 'limit must be less than or equal to 100', category: 'VALIDATION_ERROR' })
    }
    const wanted = url.searchParams.get('properties')?.split(',').filter(Boolean) || HUBSPOT_DEFAULT_PROPERTIES[resourceName] || []
    const associations = (url.searchParams.get('associations') || '').split(',').filter(Boolean)
    const shape = (record) => {
      const properties = Object.fromEntries(wanted.filter((p) => p in record.properties).map((p) => [p, record.properties[p]]))
      const out = { id: record.id, properties: { ...properties, hs_object_id: record.id }, createdAt: record.createdAt, updatedAt: record.updatedAt, archived: false }
      if (resourceName === 'deals' && associations.includes('companies') && record.companyId) {
        out.associations = { companies: { results: [{ id: record.companyId, type: 'deal_to_company' }] } }
      }
      return out
    }
    const listed = page(url, data[resourceName] || [])
    return send(res, 200, { ...listed, result: listed.result.map(shape) })
  }

  function stripe(res, account, resourceName, url) {
    // Stripe's list limit is 1 to 100 (docs.stripe.com/api/pagination: "limit … between 1 and 100").
    const limit = Number(url.searchParams.get('limit') || 10)
    if (!(limit >= 1 && limit <= 100)) {
      return appRefuses(res, 400, { error: { type: 'invalid_request_error', code: 'parameter_invalid_integer', param: 'limit', message: 'This value must be less than or equal to 100.' } })
    }
    let records = account.data?.[resourceName] || []
    // Subscriptions: without `status`, Stripe lists only the ones not cancelled
    // (docs.stripe.com/api/subscriptions/list, status: "If no value is supplied,
    // all subscriptions that have not been canceled are returned"). `all` lists every one.
    if (resourceName === 'subscriptions') {
      const status = url.searchParams.get('status')
      if (status && status !== 'all') records = records.filter((s) => s.status === status)
      else if (!status) records = records.filter((s) => s.status !== 'canceled')
    }
    return send(res, 200, page(url, records))
  }

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  return {
    url: baseUrl,
    state,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve)
        server.closeAllConnections()
      }),
  }
}

function publicAccount({ proxy: _proxy, data: _data, ...rest }) {
  return rest
}

function errorName(status) {
  return (
    {
      400: 'Bad Request',
      401: 'Unauthorized',
      402: 'Payment Required',
      404: 'Not Found',
      405: 'Method Not Allowed',
      429: 'Too Many Requests',
      500: 'Internal Server Error',
      502: 'Bad Gateway',
      503: 'Service Unavailable',
      504: 'Gateway Timeout',
    }[status] || 'Error'
  )
}
