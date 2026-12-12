// "Under the hood": the Truto calls the server made while it answered each
// /api request, for the developer drawer. Every value goes through `redact`
// before it is kept: the drawer never holds the API token, a link token, an
// MCP URL, the webhook secret or any other secret.
import { AsyncLocalStorage } from 'node:async_hooks'

export const KEEP_REQUESTS = 25
const SAMPLE_FIELDS = 8
const SAMPLE_TEXT = 60
const SAMPLE_DEPTH = 3
export const HIDDEN = 'hidden'

// Field names whose values are never shown, at any depth.
const SECRET_KEY = /token|secret|password|passwd|api[-_]?key|^key$|signature|authori[sz]ation|cookie|credential|^url$|_url$|^context$|^code$|refresh|bearer/i

// The /api routes, with their ids made generic, so the drawer can pick the
// newest request of each route a screen uses.
export function routeOf(method, path) {
  const generic = path.replace(/^\/api\/customers\/[^/]+\/reminders$/, '/api/customers/:id/reminders')
  return `${method} ${generic}`
}

// Truto's answers for its own admin routes: the only fields the drawer shows
// of each record. Proxy answers (the apps' own data, which the screens show
// anyway) pass whole, through the deny-list below.
const ALLOW = [
  [/^\/integrated-account$/, ['id', 'tenant_id', 'status', 'integration', 'created_at', 'updated_at']],
  [/^\/integrated-account\/[^/]+\/mcp$/, ['id', 'name', 'config', 'expires_at', 'created_at']],
  [/^\/integrated-account\/[^/]+\/mcp\/[^/]+$/, ['id']],
  [/^\/link-token$/, []],
]

export function createRedactor(secrets = []) {
  const known = secrets.filter((s) => typeof s === 'string' && s.length >= 4)
  // Strings that are, or hold, a secret: the configured ones, Truto's token
  // prefixes, an MCP URL and a bearer header.
  const secretText = (s) =>
    known.some((k) => s.includes(k)) || /trtmcp_|trtlnk_|\/mcp\/trtmcp|https?:\/\/[^\s"']*\/mcp\/[^\s"'/]+|bearer\s+\S/i.test(s)

  function redact(value, depth = 0) {
    if (typeof value === 'string') return secretText(value) ? HIDDEN : value.length > SAMPLE_TEXT ? `${value.slice(0, SAMPLE_TEXT - 1)}…` : value
    if (value === null || typeof value !== 'object') return value
    if (depth >= SAMPLE_DEPTH) return Array.isArray(value) ? `[${value.length} items]` : '{…}'
    if (Array.isArray(value)) {
      const shown = value.slice(0, 3).map((v) => redact(v, depth + 1))
      return value.length > 3 ? [...shown, `… ${value.length - 3} more`] : shown
    }
    const entries = Object.entries(value)
    const out = {}
    for (const [k, v] of entries.slice(0, SAMPLE_FIELDS)) out[k] = SECRET_KEY.test(k) ? HIDDEN : redact(v, depth + 1)
    if (entries.length > SAMPLE_FIELDS) out['…'] = `${entries.length - SAMPLE_FIELDS} more fields`
    return out
  }

  // A short sample of an answer: the first record of a list, or the object,
  // cut to the allowed fields for Truto's own routes, then redacted.
  function sample(path, answer) {
    if (answer === undefined || answer === null) return { sample: null }
    const list = answer && typeof answer === 'object' && Array.isArray(answer.result) ? answer.result : null
    let record = list ? list[0] ?? null : answer
    const allow = ALLOW.find(([pattern]) => pattern.test(path))?.[1]
    if (allow && record && typeof record === 'object') {
      const kept = Object.fromEntries(allow.filter((k) => k in record).map((k) => [k, record[k]]))
      const left = Object.keys(record).filter((k) => !allow.includes(k))
      record = left.length ? { ...kept, ...Object.fromEntries(left.map((k) => [k, HIDDEN])) } : kept
    }
    return {
      ...(list ? { records: list.length, more: Boolean(answer.next_cursor) } : {}),
      sample: redact(record),
    }
  }

  return { redact, sample, secretText }
}

// One log per app. `middleware` wraps each /api request; `onCall` goes to the
// Truto client; `requests()` is what GET /api/under-the-hood answers.
export function createCallLog({ secrets, accountName = () => null, now = Date.now, keep = KEEP_REQUESTS }) {
  const current = new AsyncLocalStorage()
  const { redact, sample, secretText } = createRedactor(secrets)
  const kept = []
  let nextId = 1

  function onCall(call) {
    const request = current.getStore()
    if (!request) return
    const accountId = call.query?.integrated_account_id || call.path.match(/^\/integrated-account\/([^/]+)/)?.[1] || null
    request.calls.push({
      method: call.method,
      // A path that held a secret (never expected) is hidden whole.
      path: secretText(call.path) ? HIDDEN : call.path,
      query: redact(call.query || {}),
      account: accountId ? { id: accountId, app: accountName(accountId) } : null,
      status: call.status ?? 'network error',
      ok: typeof call.status === 'number' && call.status < 400,
      retry: call.attempt > 1,
      attempt: call.attempt,
      idempotent: call.idempotent,
      ms: call.ms,
      ...sample(call.path, call.answer),
    })
  }

  async function middleware(c, next) {
    const request = { id: nextId++, route: routeOf(c.req.method, c.req.path), at: new Date(now()).toISOString(), calls: [] }
    const started = performance.now()
    try {
      await current.run(request, next)
    } finally {
      request.ms = Math.round(performance.now() - started)
      request.status = c.res?.status ?? null
      kept.unshift(request)
      kept.length = Math.min(kept.length, keep)
    }
  }

  return { onCall, middleware, requests: () => kept }
}
