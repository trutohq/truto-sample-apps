// A small client for the Truto API: Bearer token, JSON, paging, retries on a
// 429 and on a short outage, and errors that keep the API's own message.

// One failed Truto call. `status` is null when Truto could not be reached.
// `remote` says the error is the connected app's, passed on by Truto
// (`truto_is_remote_error: true`); `code` is Truto's `truto_error_code`.
export class TrutoApiError extends Error {
  constructor(status, method, path, body, { cause, accountId = null } = {}) {
    const detail =
      (body && typeof body === 'object' && (body.message || body.error)) ||
      (typeof body === 'string' && body) ||
      'no message'
    super(
      status === null
        ? `Could not reach Truto for ${method} ${path}: ${cause?.cause?.code || cause?.message || 'network error'}`
        : `Truto answered ${status} to ${method} ${path}: ${detail}`
    )
    this.name = 'TrutoApiError'
    // The network error behind it, so callers can tell whether the request left.
    if (cause !== undefined) this.cause = cause
    this.status = status
    this.body = body
    this.network = status === null
    // The integrated account the call was for, so the error can name its app.
    // Account routes (`/integrated-account/:id/...`) name it in the path.
    this.accountId = accountId || String(path || '').match(/^\/integrated-account\/([^/?]+)\//)?.[1] || null
    this.remote = Boolean(body && typeof body === 'object' && body.truto_is_remote_error === true)
    this.code = (body && typeof body === 'object' && body.truto_error_code) || null
  }
}

const MAX_ATTEMPTS = 3
const MAX_WAIT_MS = 60_000
// The waits before the 2nd and 3rd try after a 502, 503, 504 or a network error.
export const RETRY_WAITS_MS = [250, 750]
const OUTAGE = new Set([502, 503, 504])
// Without a limit, a call Truto never answers keeps the page loading forever.
export const CALL_TIMEOUT_MS = 20_000

// Network errors where the request surely never reached Truto: no connection
// was made. After any other (a reset, a socket closed mid-answer), Truto may be
// running the write still, and its idempotency store keeps the answer only
// after the write ends, so a retry then could write twice.
const NEVER_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'])
export function neverSent(error) {
  const cause = error?.cause
  if (!cause) return false
  if (NEVER_SENT.has(cause.code)) return true
  // Several addresses tried: an AggregateError of each one's error.
  return Array.isArray(cause.errors) && cause.errors.length > 0 && cause.errors.every((e) => NEVER_SENT.has(e?.code))
}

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
  // The longest one attempt may take, answer included. A call that runs out of
  // time is never sent again: Truto may still be running it.
  timeoutMs = CALL_TIMEOUT_MS,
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
  //
  // When to try again:
  // - 429 without a `truto_error_code`: a rate limit. Wait Retry-After, then
  //   try again, any method (the app refused the call, so nothing was written).
  // - 429 with a `truto_error_code`, and 402: a plan limit. Never.
  // - 502, 503, 504: only a call that changes nothing (GET, or `safeToRepeat`
  //   for a read sent as POST). A write may have happened before the error,
  //   and Truto keeps the error under its key, so it is never sent again.
  // - Network error: a call that changes nothing; a write with an
  //   idempotency key once, with the same key, and only when the request
  //   surely never reached Truto (no connection made, see neverSent).
  async function request(method, path, { query, body, idempotencyKey, safeToRepeat = method === 'GET' } = {}) {
    const url = new URL(apiUrl + path)
    for (const [key, value] of Object.entries(query || {})) {
      if (value === undefined || value === null) continue
      url.searchParams.set(key, String(value))
    }
    let rateRetries = 0
    let outageRetries = 0
    for (let attempt = 1; ; attempt++) {
      const key = idempotencyKey && (rateRetries === 0 ? idempotencyKey : `${idempotencyKey}-retry${rateRetries}`)
      const started = performance.now()
      // What this attempt got back, for onCall: the status (null on a network error) and the answer.
      const seen = { status: null, answer: undefined }
      const callInfo = () => ({ method, path, query: Object.fromEntries(url.searchParams), attempt, idempotent: Boolean(key), started, ...seen })
      const signal = AbortSignal.timeout(timeoutMs)
      // A time-out names itself, and never counts as "surely never sent".
      const timedOut = (cause) =>
        signal.aborted && cause?.name === 'TimeoutError'
          ? Object.assign(
              new TrutoApiError(null, method, path, null, {
                cause: new Error(`no answer within ${+(timeoutMs / 1000).toFixed(1)} s`),
                accountId: query?.integrated_account_id,
              }),
              { timedOut: true }
            )
          : null
      try {
        let response
        try {
          response = await fetchImpl(url, {
            method,
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: 'application/json',
              ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
              ...(key ? { 'Idempotency-Key': key } : {}),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal,
          })
        } catch (cause) {
          const timeout = timedOut(cause)
          if (timeout) throw timeout
          const canRepeat = safeToRepeat ? attempt < MAX_ATTEMPTS : Boolean(key) && outageRetries === 0 && neverSent(cause)
          if (canRepeat) {
            report(callInfo())
            seen.reported = true
            await sleep(RETRY_WAITS_MS[Math.min(outageRetries++, RETRY_WAITS_MS.length - 1)])
            continue
          }
          throw new TrutoApiError(null, method, path, null, { cause, accountId: query?.integrated_account_id })
        }
        seen.status = response.status
        let text
        try {
          text = await response.text()
        } catch (cause) {
          throw timedOut(cause) || new TrutoApiError(null, method, path, null, { cause, accountId: query?.integrated_account_id })
        }
        const parsed = parseBody(text)
        seen.answer = parsed
        const planLimit = parsed && typeof parsed === 'object' && parsed.truto_error_code
        // Truto passes an app's rate limit on as 429 and does not retry Proxy
        // calls itself: wait as long as Retry-After says, then try again.
        if (response.status === 429 && !planLimit && attempt < MAX_ATTEMPTS) {
          report(callInfo())
          seen.reported = true
          rateRetries++
          await sleep(retryAfterMs(response.headers.get('retry-after')))
          continue
        }
        if (OUTAGE.has(response.status) && safeToRepeat && attempt < MAX_ATTEMPTS) {
          report(callInfo())
          seen.reported = true
          await sleep(RETRY_WAITS_MS[Math.min(outageRetries++, RETRY_WAITS_MS.length - 1)])
          continue
        }
        if (!response.ok) throw new TrutoApiError(response.status, method, path, parsed, { accountId: query?.integrated_account_id })
        return parsed
      } finally {
        if (!seen.reported) report(callInfo())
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
