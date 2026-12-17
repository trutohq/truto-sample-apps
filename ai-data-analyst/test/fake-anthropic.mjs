// A stand-in for the Anthropic Messages API (POST /v1/messages) on
// 127.0.0.1, for the tests. It refuses what the real API refuses, in its
// error shape ({ type: 'error', error: { type, message } }), and answers with
// scripted messages. Every request is recorded, headers included, so a test
// can check what the app sent.
//
// Rules, and where they come from:
// - The key, in x-api-key or as "Authorization: Bearer <key>" (how
//   @anthropic-ai/sdk 1.x sends it), missing or wrong: 401
//   authentication_error (docs.anthropic.com/en/api/errors).
// - anthropic-version missing: 400 invalid_request_error (docs.anthropic.com/en/api/versioning).
// - model, max_tokens or messages missing; the first message not from the
//   user: 400 (docs.anthropic.com/en/api/messages).
// - A tool_use without a tool_result for its id at the start of the next
//   user message: 400 (docs.anthropic.com/en/docs/build-with-claude/tool-use).
// - A tool name outside ^[a-zA-Z0-9_-]{1,128}$: 400 (same page).
// - temperature, top_p or top_k, and thinking with budget_tokens, on Opus
//   4.7 and later: 400 (the Claude API skill's model-migration guide).
// - tool_choice "any" or "tool" together with thinking: 400 (tool-use docs,
//   "Forcing tool use").
// - A strict tool whose schema has an object without additionalProperties
//   false, a number or string limit, or anyOf next to type or properties:
//   400 (platform.claude.com/docs/en/build-with-claude/structured-outputs,
//   "JSON Schema limitations", read on 17 December 2026).
// - Over the schema complexity limits, counted over all strict tools of one
//   request together: more than 20 strict tools, more than 24 optional
//   parameters (each property not in its object's required list), or more
//   than 16 parameters with a union type (anyOf, or a type array): 400 (same
//   page, "Schema complexity limits", "Explicit limits", read on
//   17 December 2026). The page also names internal limits on the compiled
//   grammar ("Schema is too complex for compilation") with no numbers; the
//   stand-in cannot check those.
import { createServer } from 'node:http'

export const VALID_KEY = 'test-anthropic-key'
export const ANTHROPIC_VERSION_HEADER = 'anthropic-version'

const TOOL_NAME = /^[a-zA-Z0-9_-]{1,128}$/

function refusal(status, type, message) {
  return { status, body: { type: 'error', error: { type, message }, request_id: `req_fake_${status}` } }
}

// A strict tool's schema: every object needs additionalProperties false, and
// number and string limits (minimum, maxLength, ...) are not taken. Returns
// what is wrong, or null.
const STRICT_UNSUPPORTED = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength']
function strictSchemaProblem(schema, path) {
  if (!schema || typeof schema !== 'object') return null
  for (const k of STRICT_UNSUPPORTED) if (k in schema) return `${path}.${k}: is not supported with strict`
  if (schema.type === 'object' && schema.additionalProperties !== false) return `${path}: additionalProperties must be false with strict`
  if (schema.anyOf && ('type' in schema || 'properties' in schema)) return `${path}: anyOf may not be next to type or properties with strict`
  for (const [k, sub] of Object.entries(schema.properties || {})) {
    const p = strictSchemaProblem(sub, `${path}.properties.${k}`)
    if (p) return p
  }
  for (const key of ['items', 'anyOf', 'allOf']) {
    const subs = Array.isArray(schema[key]) ? schema[key] : schema[key] ? [schema[key]] : []
    for (const [i, sub] of subs.entries()) {
      const p = strictSchemaProblem(sub, `${path}.${key}[${i}]`)
      if (p) return p
    }
  }
  return null
}

export const MAX_STRICT_TOOLS = 20
export const MAX_STRICT_OPTIONAL = 24
export const MAX_STRICT_UNIONS = 16

// Counts a strict schema's optional parameters (properties not in their
// object's required list, at any depth) and parameters with a union type
// (anyOf or a type array, at any depth).
export function strictCounts(schema) {
  const counts = { optional: 0, unions: 0 }
  const walk = (s) => {
    if (!s || typeof s !== 'object') return
    if (Array.isArray(s.anyOf) || Array.isArray(s.type)) counts.unions += 1
    const required = new Set(s.required || [])
    for (const [k, sub] of Object.entries(s.properties || {})) {
      if (!required.has(k)) counts.optional += 1
      walk(sub)
    }
    for (const key of ['items', 'anyOf', 'allOf']) {
      for (const sub of Array.isArray(s[key]) ? s[key] : s[key] ? [s[key]] : []) walk(sub)
    }
  }
  walk(schema)
  return counts
}

// The first rule the request breaks, or null.
export function checkRequest(headers, body) {
  const bearer = /^Bearer (.+)$/.exec(headers.authorization || '')?.[1]
  if ((headers['x-api-key'] ?? bearer) !== VALID_KEY) return refusal(401, 'authentication_error', 'invalid x-api-key')
  if (!headers[ANTHROPIC_VERSION_HEADER]) return refusal(400, 'invalid_request_error', 'anthropic-version: header is required')
  if (!body || typeof body !== 'object') return refusal(400, 'invalid_request_error', 'The request body is not valid JSON.')
  for (const field of ['model', 'max_tokens', 'messages']) {
    if (body[field] === undefined || body[field] === null) return refusal(400, 'invalid_request_error', `${field}: Field required`)
  }
  if (!Array.isArray(body.messages) || !body.messages.length) return refusal(400, 'invalid_request_error', 'messages: at least one message is required')
  if (body.messages[0].role !== 'user') return refusal(400, 'invalid_request_error', 'messages: first message must use the "user" role')
  for (const t of body.tools || []) {
    if (!TOOL_NAME.test(t.name || '')) return refusal(400, 'invalid_request_error', `tools: name "${t.name}" does not match ^[a-zA-Z0-9_-]{1,128}$`)
    if (t.strict === true) {
      const problem = strictSchemaProblem(t.input_schema, 'input_schema')
      if (problem) return refusal(400, 'invalid_request_error', `tools.${t.name}.${problem}`)
    }
  }
  const strict = (body.tools || []).filter((t) => t.strict === true)
  if (strict.length > MAX_STRICT_TOOLS) return refusal(400, 'invalid_request_error', `tools: at most ${MAX_STRICT_TOOLS} tools may have strict: true (found ${strict.length})`)
  const totals = strict.map((t) => strictCounts(t.input_schema)).reduce((a, c) => ({ optional: a.optional + c.optional, unions: a.unions + c.unions }), { optional: 0, unions: 0 })
  if (totals.optional > MAX_STRICT_OPTIONAL) return refusal(400, 'invalid_request_error', `tools: strict schemas may have at most ${MAX_STRICT_OPTIONAL} optional parameters in total (found ${totals.optional})`)
  if (totals.unions > MAX_STRICT_UNIONS) return refusal(400, 'invalid_request_error', `tools: strict schemas may have at most ${MAX_STRICT_UNIONS} parameters with union types in total (found ${totals.unions})`)
  const modern = /claude-(opus|sonnet|fable)-5|claude-opus-4-[789]/.test(String(body.model))
  if (modern) {
    for (const p of ['temperature', 'top_p', 'top_k']) {
      if (body[p] !== undefined) return refusal(400, 'invalid_request_error', `${p}: is not supported on this model`)
    }
    if (body.thinking?.budget_tokens !== undefined) return refusal(400, 'invalid_request_error', 'thinking.budget_tokens: is not supported on this model; use thinking.type "adaptive"')
  }
  if (body.thinking && body.thinking.type !== 'disabled' && ['any', 'tool'].includes(body.tool_choice?.type)) {
    return refusal(400, 'invalid_request_error', 'Thinking may not be enabled when tool_choice forces tool use.')
  }
  // Every tool_use needs its tool_result right after, in the next user message.
  for (let i = 0; i < body.messages.length; i++) {
    const m = body.messages[i]
    if (m.role !== 'assistant' || !Array.isArray(m.content)) continue
    const ids = m.content.filter((b) => b.type === 'tool_use').map((b) => b.id)
    if (!ids.length) continue
    const next = body.messages[i + 1]
    if (!next) continue
    const answered = new Set(Array.isArray(next.content) ? next.content.filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id) : [])
    const missing = ids.filter((id) => !answered.has(id))
    if (missing.length) {
      return refusal(400, 'invalid_request_error', `messages.${i + 1}: tool_use ids were found without tool_result blocks immediately after: ${missing.join(', ')}`)
    }
  }
  return null
}

let nextId = 1
export const toolUse = (name, input) => ({ type: 'tool_use', id: `toolu_fake_${nextId++}`, name, input })
export const text = (t) => ({ type: 'text', text: t })

// `script`: a list of steps, one for each call. A step is a list of content
// blocks, or a function (body) => blocks. When the script runs out, the last
// step is used again.
// `faults`: [{ status, type, message, delay, times, stopReason }] taken first,
// one per call: an error answer, a wait before answering (delay, in ms), or a
// message with another stop_reason ("refusal").
export async function startFakeAnthropic({ script = [], faults = [], port = 0 } = {}) {
  const state = { requests: [] }
  const pending = faults.map((f) => ({ times: 1, ...f }))
  let step = 0
  const sockets = new Set()
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const raw = Buffer.concat(chunks).toString('utf8')
    let body = null
    try {
      body = JSON.parse(raw)
    } catch {
      body = null
    }
    state.requests.push({ method: req.method, url: req.url, headers: { ...req.headers }, body, raw })
    const send = (status, payload) => {
      if (res.destroyed) return
      res.writeHead(status, { 'content-type': 'application/json', 'request-id': `req_fake_${state.requests.length}` })
      res.end(JSON.stringify(payload))
    }
    if (req.method !== 'POST' || req.url.split('?')[0] !== '/v1/messages') return send(404, refusal(404, 'not_found_error', 'Not found').body)
    const broken = checkRequest(req.headers, body)
    if (broken) return send(broken.status, broken.body)
    const fault = pending.find((f) => f.times > 0)
    if (fault) {
      fault.times -= 1
      if (fault.delay) await new Promise((resolve) => setTimeout(resolve, fault.delay))
      if (fault.status) return send(fault.status, { type: 'error', error: { type: fault.type || 'api_error', message: fault.message || 'Fault on purpose' } })
      if (fault.stopReason) return send(200, message(body, [], fault.stopReason))
    }
    const current = script[Math.min(step, script.length - 1)]
    step += 1
    let blocks
    try {
      blocks = typeof current === 'function' ? current(body) : current || [text('No script.')]
    } catch (error) {
      // A broken test script answers at once instead of leaving the call hanging.
      return send(500, { type: 'error', error: { type: 'api_error', message: `Test script failed: ${error.message}` } })
    }
    send(200, message(body, blocks, blocks.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn'))
  })
  server.on('connection', (s) => {
    sockets.add(s)
    s.on('close', () => sockets.delete(s))
  })
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    state,
    close: () =>
      new Promise((resolve) => {
        for (const s of sockets) s.destroy()
        server.close(resolve)
      }),
  }
}

function message(body, content, stopReason) {
  return {
    id: `msg_fake_${nextId++}`,
    type: 'message',
    role: 'assistant',
    model: body.model,
    content,
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 20 },
  }
}
