// A stand-in for api.truto.one, for the tests. It refuses what the real API
// refuses (each rule cites where it comes from), so the scripts are tested
// against the errors a partner can really meet.
import { createServer } from 'node:http'

export const VALID_TOKEN = 'test-api-token'
const ENV = '05daecaf-4365-42e8-8370-8b8b3a0a4d4e'

export function sampleAccounts() {
  return [
    {
      id: '1ba1f401-7183-47c5-9e39-e8e257e3c795',
      tenant_id: 'northwind-dental',
      status: 'active',
      integration: { name: 'hubspot', label: 'HubSpot' },
      proxy: [
        { resource: 'contacts', methods: ['list', 'get', 'create'] },
        { resource: 'companies', methods: ['list', 'get'] },
        { resource: 'owners', methods: ['list'] },
      ],
      data: {
        contacts: [{ id: '101', properties: { email: 'pat@example.com' } }],
        companies: [{ id: '201', properties: { name: 'Example Co' } }],
      },
    },
    {
      id: '2ca2f402-8294-48d6-af4a-f9f368f4d896',
      tenant_id: 'northwind-dental',
      status: 'active',
      integration: { name: 'quickbooks', label: 'QuickBooks' },
      proxy: [
        { resource: 'invoices', methods: ['list', 'get'] },
        { resource: 'customers', methods: ['list', 'get'] },
      ],
      data: {
        customers: [{ Id: '1', DisplayName: 'Pat Example' }],
        invoices: [{ Id: '9', TotalAmt: 120, Balance: 120 }],
      },
    },
  ]
}

export async function startFakeTruto({
  accounts = sampleAccounts(),
  mcpLimit = 3,
  pageSize = 1,
  now = () => Date.now(),
  rateLimitOnce = [],
} = {}) {
  const state = { accounts, servers: [], calls: [], nextId: 1 }
  // Paths that answer 429 once, as an app's rate limit passed on by Truto.
  const limited = new Set(rateLimitOnce)

  const send = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  // http-errors-enhanced's shape, which app.onError answers with.
  const refuse = (res, status, message) =>
    send(res, status, { statusCode: status, error: errorName(status), message })

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = raw ? JSON.parse(raw) : undefined
    state.calls.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, headers: req.headers })

    // The MCP endpoint authenticates with the token in its path, not a header
    // (docs: guides/integrated-accounts/mcp-servers, "Connect an MCP client").
    const mcp = url.pathname.match(/^\/mcp\/(.+)$/)
    if (mcp && req.method === 'POST') {
      const found = state.servers.find((s) => s.token === mcp[1])
      if (!found) return refuse(res, 401, 'Invalid MCP token')
      const account = state.accounts.find((a) => a.id === found.integrated_account_id)
      if (body?.method !== 'tools/list') {
        return send(res, 200, { jsonrpc: '2.0', id: body?.id ?? null, error: { code: -32601, message: 'Method not found' } })
      }
      const tools = toolsOf(account).filter((t) => matchesMethods(t.method, found.config?.methods))
      return send(res, 200, { jsonrpc: '2.0', id: body.id, result: { tools: tools.map((t) => ({ name: t.name, inputSchema: { type: 'object' } })) } })
    }

    if (limited.delete(url.pathname)) {
      res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '1' })
      return res.end(JSON.stringify({ statusCode: 429, error: 'Too Many Requests', message: 'Rate limited' }))
    }

    // Every other call needs `Authorization: Bearer <API token>` (openapi.yml BearerAuth).
    if (req.headers.authorization !== `Bearer ${VALID_TOKEN}`) {
      return refuse(res, 401, 'Unauthorized')
    }

    if (req.method === 'POST' && url.pathname === '/link-token') {
      // A new connection needs tenant_id (openapi.yml /link-token).
      if (!body?.tenant_id) return refuse(res, 400, 'tenant_id is required')
      return send(res, 201, { link_token: `trtlnk_${ENV}_${'a'.repeat(64)}` })
    }

    if (req.method === 'GET' && url.pathname === '/integrated-account') {
      const tenant = url.searchParams.get('tenant_id')
      const list = state.accounts.filter((a) => !tenant || a.tenant_id === tenant)
      const start = Number(url.searchParams.get('next_cursor') || 0)
      const page = list.slice(start, start + pageSize)
      const next = start + pageSize < list.length ? String(start + pageSize) : null
      return send(res, 200, { result: page.map(publicAccount), next_cursor: next })
    }

    const accountPath = url.pathname.match(/^\/integrated-account\/([^/]+)\/(capabilities|mcp)(?:\/([^/]+))?$/)
    if (accountPath) {
      const [, accountId, kind, mcpId] = accountPath
      const account = state.accounts.find((a) => a.id === accountId)
      if (!account) return refuse(res, 404, 'Integrated account not found')

      if (kind === 'capabilities' && req.method === 'GET') {
        return send(res, 200, {
          integration: { id: 'x', name: account.integration.name },
          proxy: account.proxy.map((r) => ({ resource: r.resource, methods: r.methods.map((m) => ({ method: m, name: `${account.integration.name}_${r.resource}_${m}` })) })),
        })
      }

      if (kind === 'mcp' && req.method === 'GET' && !mcpId) {
        return send(res, 200, { result: state.servers.filter((s) => s.integrated_account_id === accountId).map(publicServer), next_cursor: null })
      }

      if (kind === 'mcp' && req.method === 'DELETE' && mcpId) {
        const found = state.servers.find((s) => s.id === mcpId && s.integrated_account_id === accountId)
        if (!found) return refuse(res, 404, 'MCP Server not found')
        state.servers = state.servers.filter((s) => s !== found)
        return send(res, 200, { id: mcpId })
      }

      if (kind === 'mcp' && req.method === 'POST' && !mcpId) {
        // Rules of POST /integrated-account/:id/mcp (docs: mcp-servers,
        // "Before you start" and "From the API"; truto integratedAccountRouter).
        if (!body?.name) return refuse(res, 400, 'name is required')
        const tools = toolsOf(account)
        if (tools.length === 0) {
          return refuse(res, 400, 'This integration is not yet AI-ready. Please contact us via the dedicated Slack channel or at support@truto.one for more information.')
        }
        const count = state.servers.filter((s) => s.integrated_account_id === accountId).length
        if (count >= mcpLimit) {
          return refuse(res, 400, `Maximum of ${mcpLimit} tokens allowed per integrated account. To raise the limit, email support@truto.one.`)
        }
        const methods = body.config?.methods
        if (methods?.length && !tools.some((t) => matchesMethods(t.method, methods))) {
          return refuse(res, 400, `No tools match methods ${methods.join(', ')}`)
        }
        if (body.expires_at && Date.parse(body.expires_at) <= now() + 60_000) {
          return refuse(res, 400, 'expires_at must be more than 60 seconds in the future')
        }
        const token = `trtmcp_${ENV}_${String(state.nextId).padStart(64, '0')}`
        const created = {
          id: `mcp-${state.nextId++}`,
          name: body.name,
          integrated_account_id: accountId,
          config: body.config || {},
          expires_at: body.expires_at || null,
          token,
        }
        state.servers.push(created)
        return send(res, 201, { ...publicServer(created), token, url: `${baseUrl}/mcp/${token}` })
      }
    }

    const proxy = url.pathname.match(/^\/proxy\/([^/]+)$/)
    if (proxy && req.method === 'GET') {
      const accountId = url.searchParams.get('integrated_account_id')
      if (!accountId) return refuse(res, 400, 'integrated_account_id is required')
      const account = state.accounts.find((a) => a.id === accountId)
      if (!account) return refuse(res, 404, 'Integrated account not found')
      const resource = account.proxy.find((r) => r.resource === proxy[1] && r.methods.includes('list'))
      if (!resource) return refuse(res, 404, `Resource ${proxy[1]} not found`)
      const limit = Number(url.searchParams.get('limit') || 100)
      return send(res, 200, { result: (account.data?.[proxy[1]] || []).slice(0, limit), next_cursor: null })
    }

    return refuse(res, 404, 'Not Found')
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  return {
    url: baseUrl,
    state,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

function toolsOf(account) {
  return account.proxy.flatMap((r) => r.methods.map((m) => ({ method: m, name: `${account.integration.name}_${r.resource}_${m}` })))
}

// Method groups of an MCP server's config.methods (docs: mcp-servers, "From the API").
function matchesMethods(method, methods) {
  if (!methods?.length) return true
  const groups = { read: ['get', 'list'], write: ['create', 'update', 'delete'] }
  return methods.some((m) => m === method || groups[m]?.includes(method) || (m === 'custom' && !['get', 'list', 'create', 'update', 'delete'].includes(method)))
}

function publicAccount({ proxy, data, ...rest }) {
  return rest
}

function publicServer({ token, ...rest }) {
  return rest
}

function errorName(status) {
  return { 400: 'Bad Request', 401: 'Unauthorized', 404: 'Not Found' }[status] || 'Error'
}
