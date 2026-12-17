// The Anthropic stand-in refuses what the Messages API refuses: one test for
// each refusal, plus one that the app's own request passes every rule.
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_STRICT_OPTIONAL, MAX_STRICT_TOOLS, MAX_STRICT_UNIONS, startFakeAnthropic, strictCounts, text, VALID_KEY } from './fake-anthropic.mjs'
import { TOOLS } from '../server/analyst.mjs'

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
  test('a strict tool with anyOf next to type: 400', async () => {
    const tool = { name: 'a', strict: true, input_schema: { type: 'object', properties: { v: { type: 'string', anyOf: [{ type: 'string' }, { type: 'null' }] } }, required: ['v'], additionalProperties: false } }
    const res = await send({ ...good, tools: [tool] })
    assert.equal(res.status, 400)
    assert.match(res.body.error.message, /anyOf may not be next to type/)
  })
  const strictTool = (name, props, required = []) => ({ name, strict: true, input_schema: { type: 'object', properties: props, required, additionalProperties: false } })
  const optionalProps = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, { type: 'string' }]))
  test(`more than ${MAX_STRICT_TOOLS} strict tools: 400, and non-strict tools do not count`, async () => {
    const tools = Array.from({ length: MAX_STRICT_TOOLS }, (_, i) => strictTool(`t${i}`, {}))
    assert.equal((await send({ ...good, tools: [...tools, { name: 'loose', input_schema: { type: 'object' } }] })).status, 200)
    const res = await send({ ...good, tools: [...tools, strictTool('one_more', {})] })
    assert.equal(res.status, 400)
    assert.match(res.body.error.message, /at most 20 tools may have strict/)
  })
  test(`more than ${MAX_STRICT_OPTIONAL} optional parameters across strict tools: 400`, async () => {
    // 12 + 12 is at the limit; one more, nested in an array's object, is over it.
    const a = strictTool('a', optionalProps(12))
    assert.equal((await send({ ...good, tools: [a, strictTool('b', optionalProps(12))] })).status, 200)
    const nested = { type: 'array', items: { type: 'object', properties: { x: { type: 'string' } }, additionalProperties: false } }
    const res = await send({ ...good, tools: [a, strictTool('b', { ...optionalProps(11), list: nested })] })
    assert.equal(res.status, 400)
    assert.match(res.body.error.message, /at most 24 optional parameters in total \(found 25\)/)
    // A required parameter does not count.
    assert.equal((await send({ ...good, tools: [a, strictTool('b', { ...optionalProps(12), r: { type: 'string' } }, ['r'])] })).status, 200)
  })
  test(`more than ${MAX_STRICT_UNIONS} parameters with union types across strict tools: 400`, async () => {
    const unions = (n, prefix) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${prefix}${i}`, i % 2 ? { type: ['string', 'null'] } : { anyOf: [{ type: 'string' }, { type: 'number' }] }]))
    const all = (props) => Object.keys(props)
    const a = unions(8, 'a')
    assert.equal((await send({ ...good, tools: [strictTool('a', a, all(a)), strictTool('b', unions(8, 'b'), all(unions(8, 'b')))] })).status, 200)
    const res = await send({ ...good, tools: [strictTool('a', a, all(a)), strictTool('b', unions(9, 'b'), all(unions(9, 'b')))] })
    assert.equal(res.status, 400)
    assert.match(res.body.error.message, /at most 16 parameters with union types in total \(found 17\)/)
  })
  test("the app's own tools pass every strict rule and limit", async () => {
    assert.equal((await send({ ...good, tools: TOOLS })).status, 200)
    const strict = TOOLS.filter((t) => t.strict)
    const totals = strict.map((t) => strictCounts(t.input_schema)).reduce((a, c) => ({ optional: a.optional + c.optional, unions: a.unions + c.unions }), { optional: 0, unions: 0 })
    assert.ok(strict.length <= MAX_STRICT_TOOLS)
    assert.ok(totals.optional <= MAX_STRICT_OPTIONAL, `${totals.optional} optional parameters`)
    assert.ok(totals.unions <= MAX_STRICT_UNIONS, `${totals.unions} union parameters`)
    // Had every tool been strict, the request would have been refused.
    const res = await send({ ...good, tools: TOOLS.map((t) => ({ ...t, strict: true })) })
    assert.equal(res.status, 400)
    assert.match(res.body.error.message, /optional parameters/)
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
