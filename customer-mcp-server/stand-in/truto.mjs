// A stand-in for api.truto.one, with sample data, for `npm run demo` and the
// tests. It listens on 127.0.0.1 only. It answers the calls the samples in
// this repository make, and refuses what the real API refuses, in the same
// shape: { statusCode, error, message } plus Truto's extra fields.
//
// What it copies from the real API, and where that is documented:
// - Every call needs `Authorization: Bearer <API token>`, else 401.
//   https://truto.one/docs/guides/api-tokens/creating-api-tokens
// - A unified call needs ?integrated_account_id=, else 400
//   "integrated_account_id is required".
// - Unified APIs are part of the Pro add-on (30-day trial on the Free plan).
//   Without it, a unified call answers 402 with
//   truto_error_code "unified_add_on_required". https://truto.one/pricing
// - A list answers { result, next_cursor, prev_cursor, result_count } and is
//   paged with ?limit= and ?next_cursor=.
// - An MCP server URL is https://api.truto.one/mcp/<token>. An unknown or
//   expired token answers 404 "MCP Token not found or expired.". An account
//   holds at most a few MCP servers (3 on the Free plan), then 400.
//   expires_at must be an ISO date more than 60 seconds ahead, else 400.
// - A list filter such as ?status= reaches the help desk only when that
//   integration's unified mapping maps it. Where it does not, Truto drops it
//   and answers every record. `ignoredQuery` copies that: the keys it names
//   are dropped, as on such a help desk.
//   https://truto.one/docs/guides/integrated-accounts/mcp-servers
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'

export const STAND_IN_TOKEN = 'stand-in-api-token'
export const SAMPLE_ACCOUNT_ID = '7f3c2a10-5b4e-4c8d-9a61-2e0b7d4f9c35'
const MCP_SERVER_LIMIT = 3
const STATUS_NAMES = { 400: 'Bad Request', 401: 'Unauthorized', 402: 'Payment Required', 404: 'Not Found', 405: 'Method Not Allowed', 429: 'Too Many Requests' }

export function sampleData() {
  return {
    contacts: [
      { id: 'c-101', first_name: 'Ada', last_name: 'Park', name: 'Ada Park', title: 'Head of Operations', email_addresses: [{ email: 'ada@example.com', type: 'work' }], account: { id: 'a-1', name: 'Example Dental' }, updated_at: '2026-11-02T09:15:00.000Z' },
      { id: 'c-102', first_name: 'Ben', last_name: 'Okafor', name: 'Ben Okafor', title: 'Finance lead', email_addresses: [{ email: 'ben@example.com', type: 'work' }], account: { id: 'a-2', name: 'Example Logistics' }, updated_at: '2026-11-20T16:40:00.000Z' },
      { id: 'c-103', first_name: 'Chen', last_name: 'Liu', name: 'Chen Liu', title: 'Founder', email_addresses: [{ email: 'chen@example.org', type: 'work' }], updated_at: '2026-12-01T08:05:00.000Z' },
    ],
    tickets: [
      { id: 't-501', name: 'Cannot reset my password', description: 'The reset email never arrives.', status: { id: 'open', name: 'open' }, created_by: { id: 'u-9', name: 'Dana Example' }, created_at: '2026-12-10T10:00:00.000Z' },
      { id: 't-502', name: 'Invoice shows the wrong address', description: 'Our new office address is not on the November invoice.', status: { id: 'open', name: 'open' }, created_by: { id: 'u-7', name: 'Eli Example' }, created_at: '2026-12-11T14:30:00.000Z' },
      { id: 't-503', name: 'Thanks for the quick fix', description: 'All good now.', status: { id: 'closed', name: 'closed' }, created_by: { id: 'u-9', name: 'Dana Example' }, created_at: '2026-12-01T09:00:00.000Z' },
    ],
    comments: [],
    tools: [
      { name: 'list_all_crm_contacts', description: 'List contacts in the CRM.', method: 'list', inputSchema: { type: 'object', properties: { limit: { type: 'number' } } } },
      { name: 'get_single_crm_contact_by_id', description: 'Get one contact by id.', method: 'get', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
      { name: 'create_a_crm_contact', description: 'Create a contact.', method: 'create', inputSchema: { type: 'object' } },
    ],
  }
}

export async function startStandIn({
  token = STAND_IN_TOKEN,
  accounts = [{ id: SAMPLE_ACCOUNT_ID, unified: true, data: sampleData() }],
  pageSize = 2,
  rateLimitOnce = [],
  now = () => Date.now(),
  ignoredQuery = [],
  port = 0,
} = {}) {
  const state = { accounts, mcpServers: [], calls: [] }
  const limited = new Set(rateLimitOnce)

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers })
    res.end(body === undefined ? '' : JSON.stringify(body))
  }
  const refuse = (res, status, message, extra = {}) =>
    send(res, status, { statusCode: status, error: STATUS_NAMES[status], message, ...extra })

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    let raw = ''
    for await (const chunk of req) raw += chunk
    let body
    try {
      body = raw ? JSON.parse(raw) : undefined
    } catch {
      return refuse(res, 400, 'Request body must be valid JSON')
    }
    const path = url.pathname
    state.calls.push({ method: req.method, path, query: Object.fromEntries(url.searchParams), body })

    // The MCP endpoint takes its credential from the URL, not a header.
    const mcp = path.match(/^\/mcp\/([^/]+)$/)
    if (mcp) return answerMcp(req, res, mcp[1], body)

    if (req.headers.authorization !== `Bearer ${token}`) return refuse(res, 401, 'Unauthorized')

    if (limited.delete(`${req.method} ${path}`)) {
      return send(res, 429, { statusCode: 429, error: STATUS_NAMES[429], message: 'Rate limit exceeded' }, { 'Retry-After': '0' })
    }

    const unified = path.match(/^\/unified\/([^/]+)\/([^/]+)$/)
    if (unified) {
      const accountId = url.searchParams.get('integrated_account_id')
      if (!accountId) return refuse(res, 400, 'integrated_account_id is required')
      const account = state.accounts.find((a) => a.id === accountId)
      if (!account) return refuse(res, 404, 'Integrated account not found')
      if (!account.unified) {
        return refuse(res, 402, 'Unified APIs are part of the Pro add-on, and the 30-day trial of this team has ended.', {
          truto_error_code: 'unified_add_on_required',
          required_add_on: 'pro',
          feature: `unified_${unified[1]}`,
          unified_models: [unified[1]],
          billing_url: 'https://app.truto.one/settings/billing',
        })
      }
      return answerUnified(req, res, url, account, `${unified[1]}/${unified[2]}`, body)
    }

    const mcpCreate = path.match(/^\/integrated-account\/([^/]+)\/mcp$/)
    if (mcpCreate && req.method === 'POST') {
      const account = state.accounts.find((a) => a.id === mcpCreate[1])
      if (!body || typeof body !== 'object') return refuse(res, 400, 'Request body must be a JSON object')
      if (!body.name) return refuse(res, 400, 'Both integrated_account_id and name are required')
      if (!account) return refuse(res, 404, 'Integrated account not found')
      if (state.mcpServers.filter((s) => s.integrated_account_id === account.id).length >= MCP_SERVER_LIMIT) {
        return refuse(res, 400, `Maximum of ${MCP_SERVER_LIMIT} tokens allowed per integrated account. To raise the limit, email support@truto.one.`)
      }
      if (body.expires_at != null) {
        const iso = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/
        if (typeof body.expires_at !== 'string' || !iso.test(body.expires_at) || Number.isNaN(Date.parse(body.expires_at))) {
          return refuse(res, 400, 'Invalid expires_at format: unparsable')
        }
        if (Date.parse(body.expires_at) <= now() + 60_000) {
          return refuse(res, 400, 'expires_at should be more than 60 seconds and must be a valid future date')
        }
      }
      const created = {
        id: randomUUID(),
        name: body.name,
        integrated_account_id: account.id,
        config: body.config || {},
        expires_at: body.expires_at ?? null,
        token: `trtmcp_${randomUUID().replaceAll('-', '')}`,
      }
      state.mcpServers.push(created)
      return send(res, 200, { ...created, url: `${state.url}/mcp/${created.token}` })
    }

    const mcpDelete = path.match(/^\/integrated-account\/([^/]+)\/mcp\/([^/]+)$/)
    if (mcpDelete && req.method === 'DELETE') {
      if (!state.accounts.some((a) => a.id === mcpDelete[1])) return refuse(res, 404, 'Integrated account not found')
      const at = state.mcpServers.findIndex((s) => s.id === mcpDelete[2] && s.integrated_account_id === mcpDelete[1])
      if (at < 0) return refuse(res, 404, 'MCP Server not found')
      const [removed] = state.mcpServers.splice(at, 1)
      return send(res, 200, { id: removed.id })
    }

    return refuse(res, 404, `No route for ${req.method} ${path}`)
  })

  function answerUnified(req, res, url, account, resource, body) {
    const data = account.data
    if (resource === 'crm/contacts' && req.method === 'GET') return sendPage(res, url, data.contacts)
    if (resource === 'crm/contacts' && req.method === 'POST') {
      if (!body || typeof body !== 'object') return refuse(res, 400, 'Request body must be a JSON object')
      const emails = body.email_addresses || []
      if (emails.some((e) => !e?.email)) return refuse(res, 400, 'email_addresses[].email is required')
      if (!body.first_name && !body.last_name && !body.name && emails.length === 0 && !(body.phone_numbers || []).length) {
        return refuse(res, 400, 'A contact needs a name, an email address or a phone number')
      }
      const created = { id: `c-${200 + data.contacts.length}`, ...body, name: body.name || [body.first_name, body.last_name].filter(Boolean).join(' ') }
      data.contacts.push(created)
      return send(res, 201, created)
    }
    if (resource === 'ticketing/tickets' && req.method === 'GET') {
      const status = ignoredQuery.includes('status') ? null : url.searchParams.get('status')
      const tickets = status && status !== 'all' ? data.tickets.filter((t) => t.status?.name === status) : data.tickets
      return sendPage(res, url, tickets)
    }
    if (resource === 'ticketing/comments' && req.method === 'POST') {
      if (!body?.ticket?.id) return refuse(res, 400, 'ticket.id is required')
      if (!data.tickets.some((t) => t.id === body.ticket.id)) return refuse(res, 404, 'Ticket not found')
      if (!body.body && !body.html_body) return refuse(res, 400, 'body or html_body is required')
      const created = { id: `cm-${300 + data.comments.length}`, ...body, created_at: new Date(now()).toISOString() }
      data.comments.push(created)
      return send(res, 201, created)
    }
    return refuse(res, 404, `No route for ${req.method} /unified/${resource}`)
  }

  // Cursor paging: the cursor is opaque to callers (an offset here).
  function sendPage(res, url, items) {
    const limit = Number(url.searchParams.get('limit')) || pageSize
    const cursor = url.searchParams.get('next_cursor')
    const start = cursor ? Number(Buffer.from(cursor, 'base64url').toString()) : 0
    if (!Number.isInteger(start) || start < 0) return refuse(res, 400, 'Invalid next_cursor')
    const result = items.slice(start, start + limit)
    const end = start + result.length
    return send(res, 200, {
      result,
      next_cursor: end < items.length ? Buffer.from(String(end)).toString('base64url') : null,
      prev_cursor: null,
      result_count: result.length,
    })
  }

  // A stateless MCP server over HTTP: one JSON-RPC message per POST, a JSON
  // answer, no sessions, 202 for a notification and 405 for GET.
  function answerMcp(req, res, token, body) {
    const found = state.mcpServers.find((s) => s.token === token)
    if (!found || (found.expires_at && Date.parse(found.expires_at) <= now())) {
      return refuse(res, 404, 'MCP Token not found or expired.')
    }
    if (req.method !== 'POST') return refuse(res, 405, 'Method Not Allowed')
    if (!body || body.jsonrpc !== '2.0') return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } })
    if (body.id === undefined) return send(res, 202)
    const account = state.accounts.find((a) => a.id === found.integrated_account_id)
    const methods = found.config?.methods
    const tools = (account?.data.tools || []).filter((t) => !methods?.length || methods.includes(t.method) || (methods.includes('read') && ['list', 'get'].includes(t.method)))
    const reply = (result) => send(res, 200, { jsonrpc: '2.0', id: body.id, result })
    const fail = (code, message) => send(res, 200, { jsonrpc: '2.0', id: body.id, error: { code, message } })
    switch (body.method) {
      case 'initialize':
        return reply({
          protocolVersion: body.params?.protocolVersion || '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'truto-stand-in', version: '1.0.0' },
        })
      case 'ping':
        return reply({})
      case 'tools/list':
        return reply({ tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) })
      case 'tools/call': {
        const tool = tools.find((t) => t.name === body.params?.name)
        if (!tool) return fail(-32602, `Unknown tool: ${body.params?.name}`)
        const limit = Number(body.params?.arguments?.limit) || 10
        const payload = tool.method === 'list' ? { result: account.data.contacts.slice(0, limit), next_cursor: null } : account.data.contacts.find((c) => c.id === body.params?.arguments?.id) || null
        return reply({ content: [{ type: 'text', text: JSON.stringify(payload) }] })
      }
      default:
        return fail(-32601, 'Method not found')
    }
  }

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  state.url = `http://127.0.0.1:${server.address().port}`
  return {
    url: state.url,
    token,
    state,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}
