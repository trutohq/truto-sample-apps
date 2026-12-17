// The stand-in for Claude refuses what the Messages API refuses: one test per refusal.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { startFakeAnthropic, text, toolUse, VALID_KEY } from './fake-anthropic.mjs'

let fake
const post = async (body, key = VALID_KEY) => {
  const r = await fetch(`${fake.url}/v1/messages`, {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: r.status, body: await r.json() }
}
const base = { model: 'claude-opus-5-5', max_tokens: 1000, thinking: { type: 'adaptive' }, messages: [{ role: 'user', content: 'Hi' }] }
const tool = { name: 'search_docs', description: 'Search', input_schema: { type: 'object', properties: {} } }

describe('the stand-in for Claude', () => {
  before(async () => {
    fake = await startFakeAnthropic({ reply: (req) => (req.tools && req.messages.length === 1 ? toolUse('search_docs', {}, 'toolu_1') : text('Done.')) })
  })
  after(() => fake.close())

  test('401 for a wrong key', async () => {
    const r = await post(base, 'sk-wrong')
    assert.equal(r.status, 401)
    assert.equal(r.body.error.type, 'authentication_error')
  })

  test('404 for an unknown model', async () => {
    assert.equal((await post({ ...base, model: 'claude-nope' })).status, 404)
  })

  test('400 without max_tokens', async () => {
    const { max_tokens: _m, ...rest } = base
    assert.equal((await post(rest)).status, 400)
  })

  test('400 for thinking with budget_tokens, and an unknown effort', async () => {
    assert.equal((await post({ ...base, thinking: { type: 'enabled', budget_tokens: 2000 } })).status, 400)
    assert.equal((await post({ ...base, output_config: { effort: 'huge' } })).status, 400)
  })

  test('400 when the first message is not from the user', async () => {
    assert.equal((await post({ ...base, messages: [{ role: 'assistant', content: 'Hi' }] })).status, 400)
  })

  test('400 for a tool_use with no tool_result after it, and for a changed thinking block', async () => {
    const first = await post({ ...base, tools: [tool] })
    assert.equal(first.status, 200)
    assert.equal(first.body.content[0].type, 'thinking')
    const assistant = { role: 'assistant', content: first.body.content }
    const missing = await post({ ...base, tools: [tool], messages: [...base.messages, assistant, { role: 'user', content: 'and?' }] })
    assert.equal(missing.status, 400)
    assert.match(missing.body.error.message, /without tool_result/)
    const result = { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'No docs.' }] }
    assert.equal((await post({ ...base, tools: [tool], messages: [...base.messages, assistant, result] })).status, 200)
    const changed = { role: 'assistant', content: [{ ...first.body.content[0], thinking: 'Edited.' }, ...first.body.content.slice(1)] }
    assert.equal((await post({ ...base, tools: [tool], messages: [...base.messages, changed, result] })).status, 400)
    const dropped = { role: 'assistant', content: first.body.content.slice(1) }
    assert.equal((await post({ ...base, tools: [tool], messages: [...base.messages, dropped, result] })).status, 400)
  })

  test('400 for a tool_result with no tool_use before it', async () => {
    const r = await post({ ...base, messages: [{ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_x', content: 'x' }] }] })
    assert.equal(r.status, 400)
  })
})
