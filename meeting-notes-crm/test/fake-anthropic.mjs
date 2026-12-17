// A stand-in for api.anthropic.com's Messages API, for the tests and `npm run
// demo`. It answers the demo transcripts with ready-made summaries, and
// refuses what the real API refuses (platform.claude.com/docs: errors, the
// Messages API reference, and Opus 5.5's request rules):
// - 401 authentication_error without the demo key (x-api-key or Bearer);
// - 400 invalid_request_error for: no model or max_tokens, no messages, a last message from the assistant (prefill), temperature /
//   top_p / top_k, thinking with budget_tokens or disabled, a format that is
//   not a JSON schema, and a prompt that is too long;
// - 404 not_found_error for an unknown model and any other path.
// Failures on purpose come through `faults`: 429 rate_limit_error with
// retry-after, 500 api_error, 529 overloaded_error, a refusal, a cut-short
// answer, an unreadable answer, or no answer at all.
import { createServer } from 'node:http'
import { cannedAnswer } from './transcripts.mjs'

export const DEMO_KEY = 'sk-ant-demo-not-a-real-key'
const MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'])
// The context window, roughly in characters (4 per token, 1M tokens).
const MAX_PROMPT_CHARS = 4_000_000

const ERROR_TYPES = { 400: 'invalid_request_error', 401: 'authentication_error', 403: 'permission_error', 404: 'not_found_error', 413: 'request_too_large', 429: 'rate_limit_error', 500: 'api_error', 529: 'overloaded_error' }

export async function startFakeAnthropic({
  // [{ status, times, headers, hang, stopReason, text }]: `status` answers an
  // error; `stopReason` ('refusal', 'max_tokens') or `text` answers 200 with that.
  faults = [],
  // (body, prompt) => the JSON object to answer, instead of the ready-made one.
  respond = null,
  port = 0,
} = {}) {
  const state = { calls: [] }
  const pending = faults.map((f) => ({ times: 1, ...f }))
  const takeFault = () => {
    const fault = pending.find((f) => f.times > 0)
    if (fault) fault.times--
    return fault
  }
  let nextId = 1

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'request-id': `req_fake_${nextId++}`, ...headers })
    res.end(JSON.stringify(body))
  }
  const refuse = (res, status, message, headers) => send(res, status, { type: 'error', error: { type: ERROR_TYPES[status] || 'api_error', message } }, headers)

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    let raw = ''
    for await (const chunk of req) raw += chunk
    const bearer = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1] || null
    const key = req.headers['x-api-key'] || bearer
    const call = { method: req.method, path: url.pathname, headers: { ...req.headers }, key, body: null }
    state.calls.push(call)

    if (req.method !== 'POST' || url.pathname !== '/v1/messages') return refuse(res, 404, `${req.method} ${url.pathname} not found`)
    if (key !== DEMO_KEY) return refuse(res, 401, 'invalid x-api-key')
    let body
    try {
      body = JSON.parse(raw)
    } catch {
      return refuse(res, 400, 'The request body is not valid JSON.')
    }
    call.body = body

    if (!body.model) return refuse(res, 400, 'model: Field required')
    if (!MODELS.has(body.model)) return refuse(res, 404, `model: ${body.model}`)
    if (!Number.isInteger(body.max_tokens) || body.max_tokens < 1) return refuse(res, 400, 'max_tokens: Field required')
    if (!Array.isArray(body.messages) || body.messages.length === 0) return refuse(res, 400, 'messages: at least one message is required')
    if (body.messages.at(-1).role !== 'user') return refuse(res, 400, 'This model does not support assistant message prefill. The conversation must end with a user message.')
    for (const field of ['temperature', 'top_p', 'top_k']) {
      if (field in body) return refuse(res, 400, `${field} is not supported on this model.`)
    }
    if (body.thinking && body.thinking.type !== 'adaptive') {
      return refuse(res, 400, `thinking.type "${body.thinking.type}" is not supported on this model. Use "adaptive".`)
    }
    const format = body.output_config?.format
    if (format && (format.type !== 'json_schema' || typeof format.schema !== 'object')) return refuse(res, 400, 'output_config.format: must be a json_schema format')
    const prompt = body.messages.map((m) => (typeof m.content === 'string' ? m.content : (m.content || []).map((b) => b.text || '').join('\n'))).join('\n')
    if (prompt.length + String(body.system || '').length > MAX_PROMPT_CHARS) return refuse(res, 400, 'prompt is too long')

    const fault = takeFault()
    if (fault?.hang) return
    if (fault?.status) return refuse(res, fault.status, fault.message || `fake ${ERROR_TYPES[fault.status] || 'error'}`, fault.headers)

    const answer = fault?.text ?? JSON.stringify(respond ? respond(body, prompt) : cannedAnswer(prompt))
    const stopReason = fault?.stopReason || 'end_turn'
    const content = stopReason === 'refusal' ? [] : [{ type: 'text', text: stopReason === 'max_tokens' ? answer.slice(0, Math.floor(answer.length / 2)) : answer }]
    return send(res, 200, {
      id: `msg_fake_${nextId++}`,
      type: 'message',
      role: 'assistant',
      model: body.model,
      content,
      stop_reason: stopReason,
      stop_sequence: null,
      ...(stopReason === 'refusal' ? { stop_details: { type: 'refusal', explanation: 'The request was declined.' } } : {}),
      usage: { input_tokens: Math.ceil(prompt.length / 4), output_tokens: Math.ceil(answer.length / 4) },
    })
  })

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    state,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve)
        server.closeAllConnections()
      }),
  }
}
