// A stand-in for the Claude Messages API (POST /v1/messages), for the tests.
// The real Anthropic SDK talks to it (baseURL). It refuses what the API
// refuses, each rule with its source (platform.claude.com/docs/en/api/messages
// and the API's errors page):
// - A missing or wrong key (x-api-key, or Authorization: Bearer): 401 authentication_error.
// - No model, no max_tokens, or no messages: 400 invalid_request_error.
// - thinking.budget_tokens on Opus 5.5: 400 (adaptive thinking only).
// - A forced tool_choice ("any" or "tool") with thinking on: 400.
// - Messages that don't start with the user and alternate: 400.
// - A tool_result whose tool_use_id is not a tool_use of the message before: 400.
// Answers come from `script(body, turn)`, which returns { content, stop_reason }.
import { createServer } from 'node:http'

export const VALID_AI_KEY = 'test-ai-key'

export async function startFakeAnthropic({ script, faults = [] } = {}) {
  const state = { requests: [] }
  const pending = faults.map((f) => ({ times: 1, ...f }))
  const send = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  const refuse = (res, status, type, message) => send(res, status, { type: 'error', error: { type, message } })

  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    if (req.method !== 'POST' || !req.url.startsWith('/v1/messages')) return refuse(res, 404, 'not_found_error', 'Not found')
    // SDK 1.x sends the key as a bearer token; older clients send x-api-key.
    const key = req.headers['x-api-key'] || (req.headers.authorization || '').replace(/^Bearer /, '')
    if (key !== VALID_AI_KEY) return refuse(res, 401, 'authentication_error', 'invalid x-api-key')
    let body
    try {
      body = JSON.parse(raw)
    } catch {
      return refuse(res, 400, 'invalid_request_error', 'The body is not valid JSON')
    }
    state.requests.push(body)
    const fault = pending.find((f) => f.times > 0)
    if (fault) {
      fault.times--
      const type = { 429: 'rate_limit_error', 529: 'overloaded_error', 500: 'api_error' }[fault.status] || 'api_error'
      return refuse(res, fault.status, type, `Answered ${fault.status} on purpose`)
    }
    if (!body.model) return refuse(res, 400, 'invalid_request_error', 'model: Field required')
    if (!Number.isInteger(body.max_tokens)) return refuse(res, 400, 'invalid_request_error', 'max_tokens: Field required')
    if (!Array.isArray(body.messages) || !body.messages.length) return refuse(res, 400, 'invalid_request_error', 'messages: Field required')
    if (body.thinking?.budget_tokens !== undefined) return refuse(res, 400, 'invalid_request_error', 'thinking.budget_tokens is not supported on this model; use thinking.type "adaptive"')
    if (body.thinking && ['any', 'tool'].includes(body.tool_choice?.type)) {
      return refuse(res, 400, 'invalid_request_error', 'Thinking may not be enabled when tool_choice forces tool use.')
    }
    for (let i = 0; i < body.messages.length; i++) {
      const m = body.messages[i]
      if (m.role !== (i % 2 === 0 ? 'user' : 'assistant')) return refuse(res, 400, 'invalid_request_error', 'messages: roles must alternate between "user" and "assistant", starting with "user"')
      const results = Array.isArray(m.content) ? m.content.filter((b) => b.type === 'tool_result') : []
      if (!results.length) continue
      const before = body.messages[i - 1]
      const ids = new Set((Array.isArray(before?.content) ? before.content : []).filter((b) => b.type === 'tool_use').map((b) => b.id))
      for (const r of results) {
        if (!ids.has(r.tool_use_id)) return refuse(res, 400, 'invalid_request_error', `unexpected tool_use_id found in tool_result blocks: ${r.tool_use_id}`)
      }
    }
    const turn = body.messages.filter((m) => m.role === 'assistant').length
    const { content, stop_reason } = script(body, turn)
    return send(res, 200, {
      id: `msg_${state.requests.length}`,
      type: 'message',
      role: 'assistant',
      model: body.model,
      content,
      stop_reason,
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 10 },
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    state,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections()
        server.close(resolve)
      }),
  }
}

// Helpers for scripts: a tool call and a text answer.
export const toolUse = (id, name, input = {}) => ({ content: [{ type: 'tool_use', id, name, input }], stop_reason: 'tool_use' })
export const text = (t) => ({ content: [{ type: 'text', text: t }], stop_reason: 'end_turn' })
