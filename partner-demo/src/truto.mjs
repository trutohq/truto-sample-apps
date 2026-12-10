// A tiny client for the Truto API: Bearer token, JSON, and errors that keep the API's own message.

export class TrutoApiError extends Error {
  constructor(status, method, path, body) {
    const detail =
      (body && typeof body === 'object' && (body.message || body.error)) ||
      (typeof body === 'string' && body) ||
      'no message'
    super(`Truto answered ${status} to ${method} ${path}: ${detail}`)
    this.name = 'TrutoApiError'
    this.status = status
    this.body = body
  }
}

export function createTrutoClient({ token, apiUrl, fetchImpl = fetch }) {
  async function request(method, path, { query, body } = {}) {
    const url = new URL(apiUrl + path)
    for (const [key, value] of Object.entries(query || {})) {
      if (value === undefined || value === null) continue
      url.searchParams.set(key, String(value))
    }
    const response = await fetchImpl(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await response.text()
    let parsed = text
    try {
      parsed = text ? JSON.parse(text) : null
    } catch {
      // Not JSON: keep the text, so the error shows what came back.
    }
    if (!response.ok) throw new TrutoApiError(response.status, method, path, parsed)
    return parsed
  }

  // Follows next_cursor until the list ends, or until `max` items are read.
  async function listAll(path, query = {}, { max = Infinity } = {}) {
    const items = []
    let cursor
    do {
      const page = await request('GET', path, {
        query: { ...query, next_cursor: cursor },
      })
      items.push(...(page?.result || []))
      cursor = page?.next_cursor || undefined
    } while (cursor && items.length < max)
    return items.slice(0, max)
  }

  return {
    request,
    listAll,
    get: (path, query) => request('GET', path, { query }),
    post: (path, body) => request('POST', path, { body }),
    delete: (path) => request('DELETE', path),
  }
}

// The MCP server's own endpoint: JSON-RPC 2.0 over HTTP POST, no API token needed.
export async function mcpRequest(url, method, params, fetchImpl = fetch) {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) }),
  })
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`The MCP server answered ${response.status} to ${method}: ${text || 'no message'}`)
  }
  const message = JSON.parse(text)
  if (message.error) {
    throw new Error(`The MCP server refused ${method}: ${message.error.message}`)
  }
  return message.result
}

// Hides the secret part of an MCP URL or token, for printing:
// https://api.truto.one/mcp/trtmcp_…1a2b
export function redact(secret) {
  const s = String(secret)
  const at = s.indexOf('/mcp/')
  const head = at >= 0 ? s.slice(0, at + 5) : ''
  const token = at >= 0 ? s.slice(at + 5) : s
  if (token.length <= 12) return `${head}…`
  const prefix = token.startsWith('trtmcp_') ? 'trtmcp_' : ''
  return `${head}${prefix}…${token.slice(-4)}`
}
