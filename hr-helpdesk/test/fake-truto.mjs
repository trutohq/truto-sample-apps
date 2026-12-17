// A stand-in for api.truto.one, for the tests and `npm run demo`. It serves a
// company's BambooHR and Google Drive through the Proxy API, and refuses what
// the real API and the apps behind it refuse. Each rule names where it comes from:
// - Truto's API: truto.one/docs (api-reference; openapi.yml for /link-token,
//   /integrated-account and /proxy), and its Google guide
//   (truto.one/docs/guides/integrations/google) for the Google app's limits.
// - BambooHR: documentation.bamboohr.com/reference (directory, time-off calculator).
// - Google Drive: developers.google.com/drive/api/reference/rest/v3/files (list, get, export).
//
// It is read-only on purpose: any Proxy call that is not a GET is refused and
// kept in `state.writes`, and the tests check that list stays empty.
import { createServer } from 'node:http'
import { seedAccounts } from './seed.mjs'

export const VALID_TOKEN = 'test-api-token'
// Truto's free plan: 2,500 weighted calls on its Google app (Google guide, "Free limits").
export const GOOGLE_FREE_CALLS = 2500

// The Proxy resources and methods each app has here (see server/hr/bamboohr.mjs
// and server/handbook.mjs for the names, which the live check confirms).
const RESOURCES = {
  bamboohr: { employees: ['list', 'get'], time_off_balances: ['list'] },
  googledrive: { files: ['list', 'get'], file_exports: ['get'] },
}
// An export weighs 2 calls on Truto's Google app, the rest 1 (Google guide).
const googleWeight = (resource) => (resource === 'file_exports' ? 2 : 1)

const errorName = (status) =>
  ({ 400: 'Bad Request', 401: 'Unauthorized', 402: 'Payment Required', 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed', 429: 'Too Many Requests', 500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable' })[status] || 'Error'

export async function startFakeTruto({
  accounts,
  pageSize = 100,
  // Paths that answer the app's 429 once, with Retry-After: 1.
  rateLimitOnce = [],
  // Failures on purpose: [{ path, method, status, remote, times, drop, hang, body, headers }].
  faults = [],
  delayMs = 0,
  googleCallLimit = GOOGLE_FREE_CALLS,
  port = 0,
} = {}) {
  const state = {
    accounts: accounts || seedAccounts(),
    calls: [],
    writes: [],
    linkTokens: [],
    googleCalls: 0,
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
    if (typeof body === 'string') {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...headers })
      return res.end(body)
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
    if (req.headers.authorization !== `Bearer ${VALID_TOKEN}`) return refuse(res, 401, 'Unauthorized')

    if (req.method === 'POST' && url.pathname === '/link-token') {
      // New connection: tenant_id. Reconnect: integrated_account_id and not tenant_id (openapi.yml /link-token).
      if (body?.integrated_account_id) {
        if (body.tenant_id) return refuse(res, 400, 'Do not send tenant_id when reauthorizing an integrated account')
        if (!findAccount(body.integrated_account_id)) return refuse(res, 404, 'Integrated account not found')
      } else if (!body?.tenant_id) {
        return refuse(res, 400, 'tenant_id is required')
      }
      // scopes: a list of OAuth scope strings (openapi.yml /link-token).
      if (body.scopes !== undefined && (!Array.isArray(body.scopes) || !body.scopes.every((s) => typeof s === 'string' && s))) {
        return refuse(res, 400, 'scopes must be an array of strings')
      }
      state.linkTokens.push(body)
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
    const [, resource, rawId] = proxy
    const recordId = rawId && decodeURIComponent(rawId)
    if (req.method !== 'GET') state.writes.push({ method: req.method, path: url.pathname })
    const accountId = url.searchParams.get('integrated_account_id')
    if (!accountId) return refuse(res, 400, 'integrated_account_id is required')
    const account = findAccount(accountId)
    if (!account) return refuse(res, 404, 'Integrated account not found')
    // A paused account: 401 integrated_account_needs_reauth (Google guide, error table).
    if (account.status === 'needs_reauth') {
      return send(res, 401, { statusCode: 401, error: 'Unauthorized', message: 'The integrated account needs to be reconnected.', truto_error_code: 'integrated_account_needs_reauth' })
    }
    const method =
      req.method === 'GET' ? (recordId ? 'get' : 'list') : req.method === 'POST' && !recordId ? 'create' : req.method === 'PATCH' && recordId ? 'update' : req.method === 'DELETE' && recordId ? 'delete' : 'unknown'
    const integration = account.integration.name
    if (!RESOURCES[integration]?.[resource]?.includes(method)) return refuse(res, 400, `Method ${method} is not defined for resource ${resource}`)
    const appError = (status, payload) => send(res, status, { ...payload, truto_is_remote_error: true })
    const data = account.data

    if (integration === 'bamboohr') {
      if (resource === 'employees') {
        if (method === 'list') return send(res, 200, page(url, data.employees))
        const found = data.employees.find((e) => e.id === recordId)
        // BambooHR answers 404 with an empty body for an unknown employee.
        return found ? send(res, 200, found) : appError(404, { statusCode: 404, message: 'Employee not found' })
      }
      // The time-off calculator is per employee, with `end` as YYYY-MM-DD (BambooHR reference).
      const employeeId = url.searchParams.get('employee_id')
      if (!employeeId) return refuse(res, 400, 'employee_id is required')
      const end = url.searchParams.get('end')
      if (end && !/^\d{4}-\d{2}-\d{2}$/.test(end)) return appError(400, { statusCode: 400, message: 'Invalid date for end' })
      if (!data.employees.some((e) => e.id === employeeId)) return appError(404, { statusCode: 404, message: 'Employee not found' })
      return send(res, 200, { result: (data.balances[employeeId] || []).map((b) => ({ ...b, end: end || null })), next_cursor: null })
    }

    // Google: Truto's Google app allows GOOGLE_FREE_CALLS weighted calls on
    // the free plan, then answers 429 truto_app_call_limit. Only 2xx answers count.
    const weight = googleWeight(resource)
    if (state.googleCalls + weight > googleCallLimit) {
      return send(res, 429, {
        statusCode: 429,
        error: 'Too Many Requests',
        message: 'The free calls on Truto\'s Google app are used.',
        truto_error_code: 'truto_app_call_limit',
        truto_app_label: account.integration.label,
        limit_key: 'truto_app_calls',
        limit: googleCallLimit,
      })
    }
    // Drive connected without read access: 403 with refusal_basis scopes_missing (Google guide, "Scopes").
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
      return send(res, 200, payload)
    }
    const driveNotFound = (id) => appError(404, { error: { code: 404, message: `File not found: ${id}.`, errors: [{ reason: 'notFound' }] } })
    if (resource === 'files' && method === 'list') {
      // A small part of Drive's `q`: name='…', mimeType='…', '<id>' in parents, trashed=false.
      const q = url.searchParams.get('q') || ''
      const name = q.match(/name\s*=\s*'([^']*)'/)?.[1]
      const type = q.match(/mimeType\s*=\s*'([^']*)'/)?.[1]
      const parent = q.match(/'([^']+)'\s+in\s+parents/)?.[1]
      const notTrashed = /trashed\s*=\s*false/.test(q)
      const listed = data.files
        .filter((f) => (name === undefined || f.name === name) && (!type || f.mimeType === type) && (!parent || f.parents?.includes(parent)) && (!notTrashed || !f.trashed))
        .map(({ text: _text, ...f }) => f)
      return ok(page(url, listed))
    }
    const file = data.files.find((f) => f.id === recordId)
    if (!file) return driveNotFound(recordId)
    if (resource === 'files') {
      const { text: _text, ...meta } = file
      return ok(meta)
    }
    // files.export: needs mimeType; only Google Docs export as text/plain (Drive reference).
    const mimeType = url.searchParams.get('mimeType')
    if (!mimeType) return appError(400, { error: { code: 400, message: 'Required parameter: mimeType', errors: [{ reason: 'required' }] } })
    if (file.mimeType !== 'application/vnd.google-apps.document' || mimeType !== 'text/plain') {
      return appError(403, { error: { code: 403, message: 'Export only supports Docs Editors files.', errors: [{ reason: 'fileNotExportable' }] } })
    }
    state.googleCalls += weight
    return send(res, 200, `﻿${file.text.replace(/\n/g, '\r\n')}`)
  })

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  return {
    url: baseUrl,
    state,
    // For `npm run demo`: puts one app's sample account back, as if connected again.
    restore: (integration) => {
      if (state.accounts.some((a) => a.integration?.name === integration)) return false
      const fresh = seedAccounts().find((a) => a.integration.name === integration)
      if (!fresh) return false
      state.accounts.push(fresh)
      return true
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections()
        server.close(resolve)
      }),
  }
}

// What Truto lists for an account: never its data or scopes.
function publicAccount({ data: _data, scopes: _scopes, missingScopes: _missing, ...account }) {
  return account
}
