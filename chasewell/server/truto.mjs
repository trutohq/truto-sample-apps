// A small client for the Truto API: Bearer token, JSON, paging, a retry on
// 429, and errors that keep the API's own message.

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

const MAX_ATTEMPTS = 3
const MAX_WAIT_MS = 60_000

// Seconds or an HTTP date, as Retry-After allows; 1 second when missing.
export function retryAfterMs(header, now = Date.now()) {
  if (!header) return 1000
  const seconds = Number(header)
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - now
  return Math.min(Math.max(Number.isFinite(ms) ? ms : 1000, 0), MAX_WAIT_MS)
}

export function createTrutoClient({
  token,
  apiUrl,
  fetchImpl = fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  // Called once for each attempt, also a failed one or a 429 that is retried,
  // with { method, path, query, attempt, idempotent, status, answer, ms }.
  // Under the hood uses it (server/underTheHood.mjs).
  onCall,
  log = console.log,
}) {
  // JSON when it is JSON; else the text, so an error shows what came back.
  function parseBody(text) {
    try {
      return text ? JSON.parse(text) : null
    } catch {
      return text
    }
  }

  // `idempotencyKey` goes out as Truto's Idempotency-Key header: a second
  // call with the same key, path and account within 24 hours returns the
  // first answer instead of calling the app again. Truto keeps that answer
  // even when it is an error, a 429 included, so each 429 retry sends its own
  // key (`<key>-retry1`, `<key>-retry2`). These keys are the same on every
  // call, so a second click that meets the same 429 gets the retry's answer.
  async function request(method, path, { query, body, idempotencyKey } = {}) {
    const url = new URL(apiUrl + path)
    for (const [key, value] of Object.entries(query || {})) {
      if (value === undefined || value === null) continue
      url.searchParams.set(key, String(value))
    }
    for (let attempt = 1; ; attempt++) {
      const key = idempotencyKey && (attempt === 1 ? idempotencyKey : `${idempotencyKey}-retry${attempt - 1}`)
      const started = performance.now()
      // What this attempt got back, for onCall: the status (null on a network error) and the answer.
      const seen = { status: null, answer: undefined }
      try {
        const response = await fetchImpl(url, {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
            ...(key ? { 'Idempotency-Key': key } : {}),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
        seen.status = response.status
        // Truto passes an app's rate limit on as 429 and does not retry Proxy
        // calls itself: wait as long as Retry-After says, then try again.
        if (response.status === 429 && attempt < MAX_ATTEMPTS) {
          seen.answer = parseBody(await response.text())
          report({ method, path, query: Object.fromEntries(url.searchParams), attempt, idempotent: Boolean(key), started, ...seen })
          seen.reported = true
          await sleep(retryAfterMs(response.headers.get('retry-after')))
          continue
        }
        const parsed = parseBody(await response.text())
        seen.answer = parsed
        if (!response.ok) throw new TrutoApiError(response.status, method, path, parsed)
        return parsed
      } finally {
        if (!seen.reported) report({ method, path, query: Object.fromEntries(url.searchParams), attempt, idempotent: Boolean(key), started, ...seen })
      }
    }
  }

  // Tells onCall about one attempt, after it ends: never the headers, and
  // never in a way that can change the call or its answer.
  function report({ started, reported: _reported, ...call }) {
    if (!onCall) return
    try {
      onCall({ ...call, ms: Math.round(performance.now() - started) })
    } catch (error) {
      log(`Could not record a Truto call for Under the hood: ${error.message}`)
    }
  }

  // Follows next_cursor, with the same query, until it is null or `max` items are read.
  async function listAll(path, query = {}, { max = Infinity } = {}) {
    const items = []
    let cursor
    do {
      const page = await request('GET', path, { query: { ...query, next_cursor: cursor } })
      items.push(...(page?.result || []))
      cursor = page?.next_cursor || undefined
    } while (cursor && items.length < max)
    return items.slice(0, max)
  }

  return {
    request,
    listAll,
    get: (path, query) => request('GET', path, { query }),
    post: (path, body, options = {}) => request('POST', path, { body, ...options }),
    delete: (path) => request('DELETE', path),
  }
}

// Hides the secret part of an MCP URL, for logs: https://api.truto.one/mcp/trtmcp_…1a2b
export function redact(secret) {
  const s = String(secret)
  const at = s.indexOf('/mcp/')
  const head = at >= 0 ? s.slice(0, at + 5) : ''
  const token = at >= 0 ? s.slice(at + 5) : s
  if (token.length <= 12) return `${head}…`
  const prefix = token.startsWith('trtmcp_') ? 'trtmcp_' : ''
  return `${head}${prefix}…${token.slice(-4)}`
}
