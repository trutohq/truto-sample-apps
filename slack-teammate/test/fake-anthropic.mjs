// A stand-in for the Anthropic Messages API (POST /v1/messages), for the
// tests. Each test scripts Claude's answers with `reply(request, n)`. It
// refuses what the real API refuses for the requests the teammate makes
// (docs.anthropic.com: Messages API, errors, tool use, adaptive thinking):
// - 401 authentication_error for a wrong x-api-key;
// - 404 not_found_error for a model it does not know;
// - 400 invalid_request_error for: no max_tokens; thinking with
//   budget_tokens (rejected on Claude Opus 5.5); an unknown effort; a first
//   message not from the user; a tool_use with no tool_result in the next
//   user turn (or a tool_result with no tool_use); an earlier thinking block
//   changed or left out.
import { createServer } from 'node:http'

export const VALID_KEY = 'sk-ant-test-key'
export const MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'])
const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max'])

// Helpers for scripted answers.
export const text = (t) => ({ content: [{ type: 'text', text: t }], stop_reason: 'end_turn' })
export const toolUse = (name, input, id = `toolu_${name}_${Math.random().toString(36).slice(2, 8)}`) => ({
  content: [{ type: 'tool_use', id, name, input }],
  stop_reason: 'tool_use',
})
export const failure = (status, type, message = type) => ({ status, error: { type, message } })

export async function startFakeAnthropic({ reply = () => text('Hello.'), port = 0 } = {}) {
  const state = { requests: [], thinking: new Map(), n: 0 }
  const send = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'request-id': `req_${state.n}` })
    res.end(JSON.stringify(body))
  }
  const refuse = (res, status, type, message) => send(res, status, { type: 'error', error: { type, message } })

  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    if (req.method !== 'POST' || new URL(req.url, 'http://127.0.0.1').pathname !== '/v1/messages') return refuse(res, 404, 'not_found_error', 'Not found')
    // The SDK (1.22) sends the key as a Bearer token; older clients send x-api-key.
    const key = req.headers['x-api-key'] || String(req.headers.authorization || '').replace(/^Bearer /, '')
    if (key !== VALID_KEY) return refuse(res, 401, 'authentication_error', 'invalid x-api-key')
    let body
    try {
      body = JSON.parse(raw)
    } catch {
      return refuse(res, 400, 'invalid_request_error', 'The body is not valid JSON')
    }
    state.requests.push(structuredClone(body))
    const problem = check(body, state)
    if (problem) return refuse(res, problem.status || 400, problem.type || 'invalid_request_error', problem.message)

    const n = state.n++
    let scripted
    try {
      scripted = await reply(body, n)
    } catch (error) {
      return refuse(res, 500, 'api_error', error.message)
    }
    if (scripted.status) return send(res, scripted.status, { type: 'error', error: scripted.error })
    // Every answer starts with a thinking block, which must come back unchanged.
    const signature = `sig_${n}`
    const thinking = { type: 'thinking', thinking: `Thinking ${n}.`, signature }
    state.thinking.set(signature, thinking.thinking)
    return send(res, 200, {
      id: `msg_${n}`,
      type: 'message',
      role: 'assistant',
      model: body.model,
      content: [thinking, ...scripted.content],
      stop_reason: scripted.stop_reason,
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 10 },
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

const blocks = (content) => (typeof content === 'string' ? [{ type: 'text', text: content }] : content || [])

function check(body, state) {
  if (!MODELS.has(body.model)) return { status: 404, type: 'not_found_error', message: `model: ${body.model}` }
  if (!Number.isInteger(body.max_tokens) || body.max_tokens < 1) return { message: 'max_tokens: Field required' }
  if (body.thinking) {
    if (body.thinking.budget_tokens !== undefined || body.thinking.type === 'enabled') {
      return { message: 'thinking.type.enabled is not supported for this model. Use thinking.type.adaptive.' }
    }
    if (!['adaptive', 'disabled'].includes(body.thinking.type)) return { message: `thinking.type: unknown ${body.thinking.type}` }
  }
  if (body.output_config?.effort !== undefined && !EFFORTS.has(body.output_config.effort)) return { message: `output_config.effort: unknown ${body.output_config.effort}` }
  const messages = body.messages
  if (!Array.isArray(messages) || !messages.length) return { message: 'messages: at least one message is required' }
  if (messages[0].role !== 'user') return { message: 'messages: first message must use the "user" role' }
  const tools = new Set((body.tools || []).map((t) => t.name))
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]
    const content = blocks(m.content)
    if (m.role === 'assistant') {
      // Assistant turns this stand-in wrote start with its thinking block, unchanged.
      const first = content[0]
      if (!first || first.type !== 'thinking') return { message: `messages.${i}.content.0: an earlier thinking block is missing` }
      if (state.thinking.get(first.signature) !== first.thinking) return { message: `messages.${i}.content.0: Invalid signature in thinking block` }
      const uses = content.filter((b) => b.type === 'tool_use')
      for (const u of uses) if (!tools.has(u.name)) return { message: `messages.${i}: tool_use ${u.name} has no tool in tools` }
      if (uses.length) {
        const next = messages[i + 1]
        const results = next && next.role === 'user' ? blocks(next.content).filter((b) => b.type === 'tool_result') : []
        for (const u of uses) {
          if (!results.some((r) => r.tool_use_id === u.id)) {
            return { message: `messages.${i + 1}: tool_use ids were found without tool_result blocks immediately after: ${u.id}` }
          }
        }
        const nextContent = blocks(next.content)
        if (nextContent.findIndex((b) => b.type !== 'tool_result') !== -1 && nextContent.findIndex((b) => b.type !== 'tool_result') < results.length) {
          return { message: `messages.${i + 1}: tool_result blocks must come first in the user turn` }
        }
      }
    } else {
      const results = content.filter((b) => b.type === 'tool_result')
      if (results.length) {
        const prev = messages[i - 1]
        const ids = new Set(prev?.role === 'assistant' ? blocks(prev.content).filter((b) => b.type === 'tool_use').map((b) => b.id) : [])
        for (const r of results) if (!ids.has(r.tool_use_id)) return { message: `messages.${i}: unexpected tool_use_id ${r.tool_use_id} in tool_result blocks` }
      }
    }
    if (i > 0 && messages[i - 1].role === m.role && m.role === 'assistant') return { message: `messages.${i}: two assistant turns in a row` }
  }
  return null
}
