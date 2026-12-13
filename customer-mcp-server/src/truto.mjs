// A small client for the Truto API: Bearer token, JSON, cursor paging, a
// retry on 429, and errors that keep the API's own answer.

export const DEFAULT_API_URL = 'https://api.truto.one'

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

  // Truto puts a machine-readable code on some errors, for example
  // "unified_add_on_required" on a 402.
  get code() {
    return (this.body && typeof this.body === 'object' && this.body.truto_error_code) || undefined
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
  apiUrl = DEFAULT_API_URL,
  fetchImpl = fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  if (!token) throw new Error('TRUTO_API_TOKEN is missing. Create one in the Truto dashboard, under Settings → API tokens, and put it in .env.')

  async function request(method, path, { query, body } = {}) {
    const url = new URL(apiUrl.replace(/\/$/, '') + path)
    for (const [key, value] of Object.entries(query || {})) {
      if (value === undefined || value === null) continue
      url.searchParams.set(key, String(value))
    }
    for (let attempt = 1; ; attempt++) {
      const response = await fetchImpl(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      // Truto answers 429 when an app (or Truto's own limit) asks callers to
      // slow down: wait as long as Retry-After says, then try again.
      if (response.status === 429 && attempt < MAX_ATTEMPTS) {
        await response.text()
        await sleep(retryAfterMs(response.headers.get('retry-after')))
        continue
      }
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
  }

  // Follows next_cursor until it is empty or `max` items are read. Truto
  // returns { result, next_cursor } for every unified list.
  async function* pages(path, query = {}) {
    let cursor
    do {
      const page = await request('GET', path, { query: { ...query, next_cursor: cursor } })
      yield page?.result || []
      cursor = page?.next_cursor || undefined
    } while (cursor)
  }

  async function listAll(path, query = {}, { max = Infinity } = {}) {
    const items = []
    for await (const page of pages(path, query)) {
      items.push(...page)
      if (items.length >= max) break
    }
    return items.slice(0, max)
  }

  return {
    request,
    pages,
    listAll,
    get: (path, query) => request('GET', path, { query }),
    post: (path, body, query) => request('POST', path, { body, query }),
    delete: (path) => request('DELETE', path),
  }
}

// One plain sentence that says what to do next, for the errors people meet
// most. Anything else keeps Truto's own message.
export function nextStep(error) {
  if (!(error instanceof TrutoApiError)) return error?.message || String(error)
  if (error.status === 402 && error.code === 'unified_add_on_required') {
    return [
      'Your Truto plan does not include the unified APIs this example uses.',
      'Turn on the Pro add-on (or its 30-day trial) in the Truto dashboard, under Settings → Billing,',
      'or call the app through the Proxy API instead, which works on every plan.',
      error.body?.billing_url ? `Billing: ${error.body.billing_url}` : '',
    ]
      .filter(Boolean)
      .join(' ')
  }
  if (error.status === 401) return 'Truto did not accept the API token. Check TRUTO_API_TOKEN, and that the token belongs to the environment the account is in.'
  if (error.status === 404) return `Truto could not find that record or account. Check TRUTO_INTEGRATED_ACCOUNT_ID. (${error.message})`
  if (error.status === 429) return 'The app asked Truto to slow down, and the retries ran out. Wait a minute and run again.'
  return error.message
}
