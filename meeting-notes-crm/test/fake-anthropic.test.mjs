// The stand-in for Claude refuses what the real Messages API refuses: one test per rule.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { DEMO_KEY, startFakeAnthropic } from './fake-anthropic.mjs'

let fake
before(async () => {
  fake = await startFakeAnthropic()
})
after(() => fake.close())

const good = { model: 'claude-opus-5-5', max_tokens: 100, messages: [{ role: 'user', content: 'Hello' }] }
const send = async (body, { key = DEMO_KEY, path = '/v1/messages' } = {}) => {
  const r = await fetch(`${fake.url}${path}`, { method: 'POST', headers: { 'x-api-key': key, 'content-type': 'application/json', 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body) })
  return { status: r.status, json: await r.json() }
}

test('a wrong key: 401 authentication_error', async () => {
  const r = await send(good, { key: 'sk-ant-wrong' })
  assert.equal(r.status, 401)
  assert.equal(r.json.error.type, 'authentication_error')
})
test('the key as a Bearer token is taken too', async () => {
  const r = await fetch(`${fake.url}/v1/messages`, { method: 'POST', headers: { authorization: `Bearer ${DEMO_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify(good) })
  assert.equal(r.status, 200)
})
test('no max_tokens: 400', async () => {
  const { max_tokens: _m, ...rest } = good
  assert.equal((await send(rest)).status, 400)
})
test('an unknown model: 404 not_found_error', async () => {
  const r = await send({ ...good, model: 'claude-3-opus-20240229' })
  assert.equal(r.status, 404)
  assert.equal(r.json.error.type, 'not_found_error')
})
test('no messages: 400', async () => {
  assert.equal((await send({ ...good, messages: [] })).status, 400)
})
test('a last message from the assistant (prefill): 400', async () => {
  assert.equal((await send({ ...good, messages: [...good.messages, { role: 'assistant', content: '{' }] })).status, 400)
})
test('temperature, top_p or top_k: 400', async () => {
  for (const extra of [{ temperature: 0 }, { top_p: 0.9 }, { top_k: 5 }]) assert.equal((await send({ ...good, ...extra })).status, 400)
})
test('thinking with budget_tokens, or disabled: 400', async () => {
  assert.equal((await send({ ...good, thinking: { type: 'enabled', budget_tokens: 1024 } })).status, 400)
  assert.equal((await send({ ...good, thinking: { type: 'disabled' } })).status, 400)
  assert.equal((await send({ ...good, thinking: { type: 'adaptive' } })).status, 200)
})
test('a format that is not a JSON schema: 400', async () => {
  assert.equal((await send({ ...good, output_config: { format: { type: 'text' } } })).status, 400)
})
test('a prompt that is too long: 400', async () => {
  const r = await send({ ...good, messages: [{ role: 'user', content: 'a'.repeat(4_000_001) }] })
  assert.equal(r.status, 400)
  assert.match(r.json.error.message, /too long/)
})
test('another path: 404', async () => {
  assert.equal((await send(good, { path: '/v1/complete' })).status, 404)
})
test('an answer is a message with JSON text', async () => {
  const r = await send(good)
  assert.equal(r.json.type, 'message')
  assert.equal(r.json.stop_reason, 'end_turn')
  assert.doesNotThrow(() => JSON.parse(r.json.content[0].text))
})
