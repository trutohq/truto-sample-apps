// A small client for the Truto API: Bearer token, JSON, paging, retries on a
// 429 and on a short outage, and errors that keep the API's own message.
// Copied from ai-native-crm/server/truto.mjs (each sample stands alone), with
// one change: a 429 `truto_rate_limit_hold` is a wait, not a plan limit.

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
    if (cause !== undefined) this.cause = cause
    this.status = status
    this.body = body
    this.network = status === null
    // The integrated account the call was for, so the error can name its app.
    this.accountId = accountId || String(path || '').match(/^\/integrated-account\/([^/?]+)/)?.[1] || null
    this.remote = Boolean(body && typeof body === 'object' && body.truto_is_remote_error === true)
    this.code = (body && typeof body === 'object' && body.truto_error_code) || null
  }
}

// A 429 with one of Truto's error codes is a plan limit (truto.one/docs: plan
// limits), except `truto_rate_limit_hold`: Truto holds calls to an app that
// rate-limited it, and says how long in Retry-After. That one is a wait.
export const RATE_LIMIT_HOLD = 'truto_rate_limit_hold'
export function isPlanLimit(body) {
  const code = body && typeof body === 'object' ? body.truto_error_code : null
  return Boolean(code) && code !== RATE_LIMIT_HOLD
}

const MAX_ATTEMPTS = 3
// A 429 is tried again only when Retry-After asks for this long or less. A
// longer hold fails at once, so the page says "busy" instead of loading for
// minutes.
export const MAX_RETRY_WAIT_MS = 10_000
// The waits before the 2nd and 3rd try after a 502, 503, 504 or a network error.
export const RETRY_WAITS_MS = [250, 750]
const OUTAGE = new Set([502, 503, 504])
// Without a limit, a call Truto never answers keeps the page loading forever.
export const CALL_TIMEOUT_MS = 20_000

// Network errors where the request surely never reached Truto: no connection was made.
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
  return Math.max(Number.isFinite(ms) ? ms : 1000, 0)
}

export function createTrutoClient({
  token,
  apiUrl,
  fetchImpl = fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  // Called once for each attempt with { method, path, query, attempt, status, ms }. Never the headers.
  onCall,
  log = console.log,
  timeoutMs = CALL_TIMEOUT_MS,
}) {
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
  // key (`<key>-retry1`, `<key>-retry2`).
  //
  // When to try again:
  // - 429 without a `truto_error_code`, or with `truto_rate_limit_hold`: a
  //   rate limit. Wait Retry-After, then try again, when it is 10 seconds
  //   or less; a longer hold fails at once.
  // - 429 with another `truto_error_code`, and 402: a plan limit. Never.
  // - 502, 503, 504: only a call that changes nothing (GET).
  // - Network error: a GET; a write with an idempotency key once, only when
  //   the request surely never reached Truto (see neverSent).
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
      const seen = { status: null }
      const signal = AbortSignal.timeout(timeoutMs)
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
        const planLimit = response.status === 429 && isPlanLimit(parsed)
        // Truto passes an app's rate limit on as 429 and does not retry Proxy
        // calls itself: wait as long as Retry-After says, then try again,
        // only when that wait is short.
        if (response.status === 429 && !planLimit && attempt < MAX_ATTEMPTS) {
          const wait = retryAfterMs(response.headers.get('retry-after'))
          if (wait <= MAX_RETRY_WAIT_MS) {
            rateRetries++
            await sleep(wait)
            continue
          }
        }
        if (OUTAGE.has(response.status) && safeToRepeat && attempt < MAX_ATTEMPTS) {
          await sleep(RETRY_WAITS_MS[Math.min(outageRetries++, RETRY_WAITS_MS.length - 1)])
          continue
        }
        if (!response.ok) throw new TrutoApiError(response.status, method, path, parsed, { accountId: query?.integrated_account_id })
        return parsed
      } finally {
        if (onCall) {
          try {
            onCall({ method, path, query: Object.fromEntries(url.searchParams), attempt, status: seen.status, ms: Math.round(performance.now() - started) })
          } catch (error) {
            log(`Could not count a Truto call: ${error.message}`)
          }
        }
      }
    }
  }

  // Follows next_cursor, with the same query, until it is null or `max` items
  // are read. Answers { items, more }: `more` is true when the list stopped at `max`.
  async function listPages(path, query = {}, { max = Infinity } = {}) {
    const items = []
    let cursor
    do {
      const page = await request('GET', path, { query: { ...query, next_cursor: cursor } })
      items.push(...(Array.isArray(page?.result) ? page.result : []))
      cursor = page?.next_cursor || undefined
    } while (cursor && items.length < max)
    return { items: items.slice(0, max), more: Boolean(cursor) || items.length > max }
  }

  return {
    request,
    listPages,
    listAll: async (path, query, options) => (await listPages(path, query, options)).items,
    get: (path, query) => request('GET', path, { query }),
    post: (path, body, options = {}) => request('POST', path, { body, ...options }),
    patch: (path, body, options = {}) => request('PATCH', path, { body, ...options }),
    delete: (path, options = {}) => request('DELETE', path, options),
  }
}
