// A stand-in for api.truto.one, for the tests and `npm run demo`. It serves a
// support team's Zendesk and Intercom through the Proxy API, and refuses what
// the real API and the help desks behind it refuse. Each rule names where it
// comes from:
// - Truto's API: truto.one/docs (api-reference; openapi.yml for /link-token,
//   /integrated-account and /proxy).
// - The resources each help desk has: truto.one/integrations/detail/{zendesk,intercom}.
// - Zendesk's own errors and search: developer.zendesk.com/api-reference
//   (ticketing/introduction "Errors", ticket-management/search, help_center).
// - Intercom's own errors: developers.intercom.com/docs/references/rest-api/errors,
//   and its conversation, search and article references.
import { createServer } from 'node:http'
import { seedAccounts } from './seed.mjs'

export const VALID_TOKEN = 'test-api-token'

// The Proxy resources and methods each help desk has (integration catalog pages).
// A POST to /proxy/{resource}/{name} runs a custom method of that name.
const RESOURCES = {
  zendesk: { search: ['list'], tickets: ['list', 'get', 'update'], ticket_comments: ['list'], users: ['list', 'get'], help_center_articles: ['list', 'get'] },
  intercom: { conversations: ['list', 'get', 'reply'], conversation_search: ['list'], articles: ['list', 'get'], me: ['list'] },
}

const ZENDESK_STATUSES = ['new', 'open', 'pending', 'hold', 'solved', 'closed']

export async function startFakeTruto({
  accounts,
  now = () => Date.now(),
  seed = {},
  pageSize = 100,
  // Paths that answer the help desk's 429 once, with Retry-After: 1.
  rateLimitOnce = [],
  // Failures on purpose: [{ path, method, status, remote, times, drop, hang, body }].
  // `times` answers (default 1; Infinity for a lasting outage). `remote: true`
  // marks the error as the help desk's (`truto_is_remote_error`).
  faults = [],
  // Every answer waits this long first (a slow Truto or help desk).
  delayMs = 0,
  port = 0,
} = {}) {
  const state = {
    accounts: accounts || seedAccounts({ now: now(), ...seed }),
    calls: [],
    idempotent: new Map(),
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
      message: fault.remote ? `The help desk answered ${fault.status}` : `Truto answered ${fault.status}`,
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
    // A paused account: 401 integrated_account_needs_reauth.
    if (account.status === 'needs_reauth') {
      return send(res, 401, { statusCode: 401, error: 'Unauthorized', message: 'The integrated account needs to be reconnected.', truto_error_code: 'integrated_account_needs_reauth' })
    }
    const method =
      req.method === 'GET'
        ? recordId
          ? 'get'
          : 'list'
        : req.method === 'POST'
          ? recordId || 'create'
          : req.method === 'PATCH' && recordId
            ? 'update'
            : req.method === 'DELETE' && recordId
              ? 'delete'
              : null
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
    // The help desk's own error, as Truto passes it on.
    const appError = (status, payload) => answer(status, { ...payload, truto_is_remote_error: true })
    const ctx = { account, resource, recordId, method, url, body, answer, appError, refuse: (status, message) => refuse(res, status, message) }
    return integration === 'zendesk' ? zendesk(ctx) : intercom(ctx)
  })

  // Zendesk's Support and Help Center APIs, as the Proxy API passes them on.
  function zendesk({ account, resource, recordId, method, url, body, answer, appError, refuse }) {
    const data = account.data
    // Zendesk's error shape: { error, description } (ticketing introduction, "Errors").
    const notFound = () => appError(404, { error: 'RecordNotFound', description: 'Not found' })

    if (resource === 'search') {
      // Truto's catalog: list_all_zendesk_search "Requires query".
      const query = url.searchParams.get('query')
      if (!query) return refuse(400, 'query is required')
      const sortBy = url.searchParams.get('sort_by')
      // Zendesk's search sorts by updated_at, created_at, priority, status or ticket_type.
      if (sortBy && !['updated_at', 'created_at', 'priority', 'status', 'ticket_type'].includes(sortBy)) {
        return appError(400, { error: 'InvalidSearchParameter', description: `sort_by ${sortBy} is not valid` })
      }
      let found = data.tickets.filter((t) => matchesQuery(t, query))
      if (sortBy) {
        const desc = url.searchParams.get('sort_order') !== 'asc'
        found = [...found].sort((a, b) => (a[sortBy] < b[sortBy] ? -1 : a[sortBy] > b[sortBy] ? 1 : 0) * (desc ? -1 : 1))
      }
      const listed = page(url, found.map((t) => ({ ...t, result_type: 'ticket' })))
      return answer(200, listed)
    }
    if (resource === 'tickets') {
      // Zendesk's ticket list starts with the oldest ticket, every status mixed in.
      if (method === 'list') return answer(200, page(url, data.tickets))
      const ticket = data.tickets.find((t) => String(t.id) === recordId)
      if (!ticket) return notFound()
      if (method === 'get') return answer(200, ticket)
      // A comment needs a body; a closed ticket can't be changed (422 RecordInvalid).
      const comment = body?.ticket?.comment
      if (ticket.status === 'closed') {
        return appError(422, { error: 'RecordInvalid', description: 'Record validation errors', details: { status: [{ description: 'Status: closed prevents ticket update' }] } })
      }
      if (!comment || typeof comment.body !== 'string' || !comment.body.trim()) {
        return appError(422, { error: 'RecordInvalid', description: 'Record validation errors', details: { base: [{ description: 'Comment: cannot be blank' }] } })
      }
      const at = new Date(now()).toISOString()
      const added = { id: 70_000 + state.nextId++, author_id: 1, body: comment.body, plain_body: comment.body, html_body: `<p>${comment.body}</p>`, public: comment.public !== false, created_at: at }
      ;(data.comments[ticket.id] ||= []).push(added)
      ticket.updated_at = at
      return answer(200, { ticket, audit: { events: [{ type: 'Comment', ...added }] } })
    }
    if (resource === 'ticket_comments') {
      // list_all_zendesk_ticket_comments needs ticket_id (catalog page).
      const ticketId = url.searchParams.get('ticket_id')
      if (!ticketId) return refuse(400, 'ticket_id is required')
      const ticket = data.tickets.find((t) => String(t.id) === ticketId)
      if (!ticket) return notFound()
      return answer(200, page(url, data.comments[ticket.id] || []))
    }
    if (resource === 'users') {
      if (method === 'list') return answer(200, page(url, data.users))
      const user = data.users.find((u) => String(u.id) === recordId)
      return user ? answer(200, user) : notFound()
    }
    // A Zendesk account without Help Center answers 404 on its articles.
    if (account.helpCenter === false) return notFound()
    if (method === 'list') return answer(200, page(url, data.articles))
    const article = data.articles.find((a) => String(a.id) === recordId)
    return article ? answer(200, article) : notFound()
  }

  // Intercom's REST API, as the Proxy API passes it on.
  function intercom({ account, resource, recordId, method, url, body, answer, appError, refuse }) {
    const data = account.data
    // Intercom's error shape: { type: "error.list", errors: [{ code, message }] } (rest-api/errors).
    const error = (status, code, message) => appError(status, { type: 'error.list', request_id: 'fake-request', errors: [{ code, message }] })
    const notFound = () => error(404, 'not_found', 'Resource Not Found')
    const listView = ({ conversation_parts: _parts, ...c }) => c

    if (resource === 'me') return answer(200, data.admin)
    if (resource === 'articles') {
      // A connection without access to articles: 403 token_unauthorized.
      if (account.articlesForbidden) return error(403, 'token_unauthorized', 'Not authorized to access resource')
      if (method === 'list') return answer(200, page(url, data.articles))
      const article = data.articles.find((a) => a.id === recordId)
      return article ? answer(200, article) : notFound()
    }
    if (resource === 'conversation_search') {
      // Search needs a query: { field, operator, value }.
      const field = url.searchParams.get('query[field]')
      const operator = url.searchParams.get('query[operator]')
      const value = url.searchParams.get('query[value]')
      if (!field || !operator || value === null) return error(400, 'parameter_not_found', 'query is required')
      if (!['=', '!=', '>', '<', '~', '!~', 'IN', 'NIN'].includes(operator)) return error(400, 'parameter_invalid', `operator ${operator} is not valid`)
      let found = data.conversations.filter((c) => (operator === '!=' ? String(c[field]) !== value : operator === '=' ? String(c[field]) === value : true))
      const sortField = url.searchParams.get('sort[field]')
      if (sortField) {
        const desc = url.searchParams.get('sort[order]') !== 'ascending'
        found = [...found].sort((a, b) => (a[sortField] - b[sortField]) * (desc ? -1 : 1))
      }
      return answer(200, page(url, found.map(listView)))
    }
    // conversations: the plain list starts with the oldest, closed ones mixed in.
    if (method === 'list') return answer(200, page(url, data.conversations.map(listView)))
    if (method === 'get') {
      const found = data.conversations.find((c) => c.id === recordId)
      return found ? answer(200, found) : notFound()
    }
    // reply: the conversation's id goes in the query (custom method).
    const id = url.searchParams.get('id')
    if (!id) return refuse(400, 'id is required')
    const conversation = data.conversations.find((c) => c.id === id)
    if (!conversation) return notFound()
    if (body?.type !== 'admin' && body?.type !== 'user') return error(400, 'parameter_invalid', 'type must be admin or user')
    if (body.type === 'admin' && !['comment', 'note'].includes(body.message_type)) return error(400, 'parameter_invalid', 'message_type must be comment or note')
    if (body.type === 'admin' && !body.admin_id) return error(400, 'parameter_not_found', 'admin_id not specified')
    if (body.type === 'admin' && String(body.admin_id) !== data.admin.id) return error(404, 'admin_not_found', 'Admin not found')
    if (typeof body.body !== 'string' || !body.body.trim()) return error(400, 'parameter_not_found', 'Body is required')
    const at = Math.floor(now() / 1000)
    // The body is kept as it came: HTML, as Intercom reads it.
    conversation.conversation_parts.conversation_parts.push({ type: 'conversation_part', id: String(95_000 + state.nextId++), part_type: body.message_type, body: body.body, created_at: at, author: data.admin })
    conversation.updated_at = at
    return answer(200, conversation)
  }

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  return {
    url: baseUrl,
    state,
    // For `npm run demo`: puts one help desk's sample account back, as if connected again.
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

// The part of Zendesk's search language the app uses: type:ticket,
// status:<value> and status<value / status>value, by the order of the statuses.
export function matchesQuery(ticket, query) {
  for (const term of query.trim().split(/\s+/)) {
    const m = term.match(/^(\w+)(:|<|>)(\w+)$/)
    if (!m) continue
    const [, field, op, value] = m
    if (field === 'type') {
      if (value !== 'ticket') return false
      continue
    }
    if (field === 'status') {
      const at = ZENDESK_STATUSES.indexOf(ticket.status)
      const wanted = ZENDESK_STATUSES.indexOf(value)
      if (op === ':' && ticket.status !== value) return false
      if (op === '<' && !(at < wanted)) return false
      if (op === '>' && !(at > wanted)) return false
    }
  }
  return true
}

function publicAccount({ data: _data, helpCenter: _hc, articlesForbidden: _af, ...rest }) {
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
      422: 'Unprocessable Entity',
      429: 'Too Many Requests',
      500: 'Internal Server Error',
      502: 'Bad Gateway',
      503: 'Service Unavailable',
      504: 'Gateway Timeout',
    }[status] || 'Error'
  )
}
