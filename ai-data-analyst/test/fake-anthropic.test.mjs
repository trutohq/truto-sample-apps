// The Anthropic stand-in refuses what the Messages API refuses: one test for
// each refusal, plus one that the app's own request passes every rule.
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { startFakeAnthropic, text, VALID_KEY } from './fake-anthropic.mjs'

let fake
before(async () => {
  fake = await startFakeAnthropic({ script: [[text('Hello.')]] })
})
after(() => fake.close())

const good = { model: 'claude-opus-5-5', max_tokens: 100, messages: [{ role: 'user', content: 'Hi' }] }

async function send(body, headers = {}) {
  const res = await fetch(`${fake.url}/v1/messages`, {
    method: 'POST',
    // A header given as undefined is left out.
    headers: Object.fromEntries(Object.entries({ 'content-type': 'application/json', 'x-api-key': VALID_KEY, 'anthropic-version': '2023-06-01', ...headers }).filter(([, v]) => v !== undefined)),
    body: JSON.stringify(body),
  })
  return { status: res.status, body: await res.json() }
}

describe('Anthropic stand-in refusals', () => {
  test('a good request is answered', async () => {
    const r = await send(good)
    assert.equal(r.status, 200)
    assert.equal(r.body.type, 'message')
    assert.equal(r.body.stop_reason, 'end_turn')
  })
  test('no key or a wrong key: 401 authentication_error', async () => {
    const r = await send(good, { 'x-api-key': 'wrong' })
    assert.equal(r.status, 401)
    assert.deepEqual([r.body.type, r.body.error.type], ['error', 'authentication_error'])
    const bearer = await send(good, { 'x-api-key': undefined, authorization: 'Bearer wrong' })
    assert.equal(bearer.status, 401)
  })
  test('the key as a Bearer header, as the SDK 1.x sends it, is taken too', async () => {
    const r = await send(good, { 'x-api-key': undefined, authorization: `Bearer ${VALID_KEY}` })
    assert.equal(r.status, 200)
  })
  test('no anthropic-version header: 400', async () => {
    const res = await fetch(`${fake.url}/v1/messages`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': VALID_KEY }, body: JSON.stringify(good) })
    assert.equal(res.status, 400)
  })
  for (const field of ['model', 'max_tokens', 'messages']) {
    test(`no ${field}: 400`, async () => {
      const body = { ...good }
      delete body[field]
      const r = await send(body)
      assert.equal(r.status, 400)
      assert.equal(r.body.error.type, 'invalid_request_error')
    })
  }
  test('first message not from the user: 400', async () => {
    assert.equal((await send({ ...good, messages: [{ role: 'assistant', content: 'Hi' }] })).status, 400)
  })
  test('a tool name with a space: 400', async () => {
    assert.equal((await send({ ...good, tools: [{ name: 'bad name', input_schema: { type: 'object' } }] })).status, 400)
  })
  test('a strict tool with an object that allows other properties: 400', async () => {
    const tool = { name: 'a', strict: true, input_schema: { type: 'object', properties: { b: { type: 'object', properties: {}, additionalProperties: false }, c: { type: 'object', properties: {} } }, additionalProperties: false } }
    const res = await send({ ...good, tools: [tool] })
    assert.equal(res.status, 400)
    assert.match(res.body.error.message, /properties\.c: additionalProperties must be false/)
  })
  test('a strict tool with a number limit: 400', async () => {
    const tool = { name: 'a', strict: true, input_schema: { type: 'object', properties: { n: { type: 'integer', minimum: 1 } }, additionalProperties: false } }
    assert.equal((await send({ ...good, tools: [tool] })).status, 400)
  })
  test('temperature on Opus 5.5: 400', async () => {
    assert.equal((await send({ ...good, temperature: 0 })).status, 400)
  })
  test('thinking with budget_tokens on Opus 5.5: 400', async () => {
    assert.equal((await send({ ...good, thinking: { type: 'enabled', budget_tokens: 2000 } })).status, 400)
  })
  test('forced tool use with thinking: 400', async () => {
    assert.equal((await send({ ...good, thinking: { type: 'adaptive' }, tool_choice: { type: 'any' }, tools: [{ name: 'a', input_schema: { type: 'object' } }] })).status, 400)
  })
  test('a tool_use without its tool_result: 400', async () => {
    const messages = [
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'a', input: {} }] },
      { role: 'user', content: 'No result' },
    ]
    const r = await send({ ...good, messages })
    assert.equal(r.status, 400)
    assert.match(r.body.error.message, /tool_result/)
  })
})
