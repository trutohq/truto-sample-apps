// The AI assistant through the real Anthropic SDK, against a stand-in for
// the Messages API that refuses what the API refuses.
import assert from 'node:assert/strict'
import { after, describe, test } from 'node:test'
import Anthropic from '@anthropic-ai/sdk'
import { createAssistant, HR_REASONS, MODEL, systemPrompt, TOOLS } from '../server/assistant.mjs'
import { SAY } from '../server/errors.mjs'
import { startFakeAnthropic, text, toolUse, VALID_AI_KEY } from './fake-anthropic.mjs'
import { ASKER, startApp } from './helpers.mjs'

const employee = { id: '101', name: 'Priya Raman', jobTitle: 'Software Engineer' }
const servers = []
after(() => Promise.all(servers.map((s) => s.close())))

async function setup(script, { key = VALID_AI_KEY, faults } = {}) {
  const fake = await startFakeAnthropic({ script, faults })
  servers.push(fake)
  const client = new Anthropic({ apiKey: key, baseURL: fake.url, maxRetries: 0 })
  return { fake, client, assistant: createAssistant({ client }) }
}

function recorder() {
  const sent = []
  return {
    sent,
    tools: {
      myTimeOff: async () => [{ type: 'Vacation', balance: 12, units: 'days', usedThisYear: 3 }],
      searchHandbook: async (q) => (/parental/.test(q) ? [{ title: 'Parental leave', url: 'https://docs.google.com/document/d/doc_3/edit', excerpt: 'Birth parents get 26 weeks.' }] : []),
      handToHr: async (reason, summary) => sent.push({ reason, summary }),
    },
  }
}

describe('the AI assistant', () => {
  test('the tools take no employee id, and the prompt holds the pay rule', () => {
    for (const tool of TOOLS) assert.equal(JSON.stringify(tool.input_schema).includes('employee'), false, tool.name)
    const prompt = systemPrompt(employee, '2026-12-16')
    assert.match(prompt, /hand_to_hr with reason "pay" for any question about an amount of pay/)
  })

  test('runs my_time_off, then answers; the request uses adaptive thinking and no forced tool', async () => {
    const { fake, assistant } = await setup((_body, turn) => (turn === 0 ? toolUse('t1', 'my_time_off') : text('You have 12 days of vacation left.')))
    const r = recorder()
    const out = await assistant.answer({ question: 'How many days off do I have?', employee, today: '2026-12-16', tools: r.tools })
    assert.deepEqual(out, { answer: 'You have 12 days of vacation left.', source: null, sentToHr: false })
    const first = fake.state.requests[0]
    assert.equal(first.model, MODEL)
    assert.deepEqual(first.thinking, { type: 'adaptive' })
    assert.equal(first.tool_choice, undefined)
    // The tool's answer went back as a tool_result for the tool_use.
    const second = fake.state.requests[1]
    assert.equal(second.messages[2].content[0].tool_use_id, 't1')
    assert.match(second.messages[2].content[0].content, /Vacation/)
  })

  test('a handbook answer links its doc', async () => {
    const { assistant } = await setup((_b, turn) => (turn === 0 ? toolUse('t1', 'search_handbook', { query: 'parental leave' }) : text('Birth parents get 26 weeks at full pay.')))
    const out = await assistant.answer({ question: 'Parental leave?', employee, today: '2026-12-16', tools: recorder().tools })
    assert.deepEqual(out.source, { title: 'Parental leave', url: 'https://docs.google.com/document/d/doc_3/edit' })
  })

  test('hand_to_hr files the question and ends with a fixed sentence', async () => {
    for (const [reason, sentence] of [['pay', SAY.pay], ['no_policy', SAY.noPolicy], ['asked_for_hr', SAY.askedForHr]]) {
      const { fake, assistant } = await setup(() => toolUse('t1', 'hand_to_hr', { reason, summary: 'Needs HR' }))
      const r = recorder()
      const out = await assistant.answer({ question: 'x', employee, today: '2026-12-16', tools: r.tools })
      assert.deepEqual(out, { answer: sentence, source: null, sentToHr: true })
      assert.deepEqual(r.sent, [{ reason: HR_REASONS[reason], summary: 'Needs HR' }])
      assert.equal(fake.state.requests.length, 1)
    }
  })

  test('a refusal runs no tool', async () => {
    const { assistant } = await setup(() => ({ content: [{ type: 'tool_use', id: 't1', name: 'hand_to_hr', input: { reason: 'pay', summary: 'x' } }], stop_reason: 'refusal' }))
    const r = recorder()
    const out = await assistant.answer({ question: 'x', employee, today: '2026-12-16', tools: r.tools })
    assert.equal(out.answer, SAY.aiFailed)
    assert.deepEqual(r.sent, [])
  })

  test('stops after 5 turns', async () => {
    const { fake, assistant } = await setup((_b, turn) => toolUse(`t${turn}`, 'my_time_off'))
    const out = await assistant.answer({ question: 'x', employee, today: '2026-12-16', tools: recorder().tools })
    assert.equal(out.answer, SAY.aiFailed)
    assert.equal(fake.state.requests.length, 5)
  })

  test('each AI failure is one plain sentence', async () => {
    const cases = [
      [{ key: 'wrong-key' }, SAY.aiKey],
      [{ faults: [{ status: 429 }] }, SAY.aiBusy],
      [{ faults: [{ status: 529 }] }, SAY.aiBusy],
      [{ faults: [{ status: 500 }] }, SAY.aiFailed],
    ]
    for (const [options, sentence] of cases) {
      const { assistant } = await setup(() => text('never'), options)
      const error = await assistant.answer({ question: 'x', employee, today: '2026-12-16', tools: recorder().tools }).catch((e) => e)
      assert.equal(error.message, sentence)
    }
  })
})

describe('the stand-in refuses what the Messages API refuses', () => {
  const post = async (fake, body, key = VALID_AI_KEY) => {
    const r = await fetch(`${fake.url}/v1/messages`, { method: 'POST', headers: { 'x-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: r.status, json: await r.json() }
  }
  const ok = { model: MODEL, max_tokens: 100, messages: [{ role: 'user', content: 'hi' }] }
  test('each refusal', async () => {
    const fake = await startFakeAnthropic({ script: () => text('hi') })
    servers.push(fake)
    assert.equal((await post(fake, ok, 'bad')).json.error.type, 'authentication_error')
    assert.equal((await post(fake, { ...ok, model: undefined })).status, 400)
    assert.equal((await post(fake, { ...ok, max_tokens: undefined })).status, 400)
    assert.equal((await post(fake, { ...ok, messages: [] })).status, 400)
    assert.equal((await post(fake, { ...ok, thinking: { type: 'enabled', budget_tokens: 1000 } })).status, 400)
    assert.equal((await post(fake, { ...ok, thinking: { type: 'adaptive' }, tool_choice: { type: 'any' } })).status, 400)
    assert.equal((await post(fake, { ...ok, messages: [{ role: 'assistant', content: 'x' }] })).status, 400)
    const orphan = [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'nope', content: 'x' }] }]
    assert.equal((await post(fake, { ...ok, messages: orphan })).status, 400)
    assert.equal((await post(fake, ok)).status, 200)
  })
})

describe('the AI behind the server', () => {
  test('a pay question never reaches the AI', async () => {
    const { fake, client } = await setup(() => text('never'))
    const h = await startApp({ app: { assistant: undefined, anthropic: client } })
    const r = await h.ask('My paycheck is short')
    assert.equal(r.json.answer, SAY.pay)
    assert.equal(fake.state.requests.length, 0)
    const inbox = await h.call('GET', '/api/inbox')
    assert.equal(inbox.json.items[0].reason, 'About pay')
    await h.close()
  })

  test('the AI\'s my_time_off reads only the asker\'s balances', async () => {
    const { client } = await setup((_b, turn) => (turn === 0 ? toolUse('t1', 'my_time_off') : text('Done.')))
    const h = await startApp({ app: { assistant: undefined, anthropic: client } })
    await h.ask('How many days off do I have?', ASKER)
    const reads = h.truto.state.calls.filter((c) => c.path === '/proxy/time_off_balances')
    assert.deepEqual(reads.map((c) => c.query.employee_id), [ASKER])
    await h.close()
  })

  test('no key: one sentence, and pay questions still go to HR', async () => {
    const h = await startApp({ app: { assistant: undefined } })
    const r = await h.ask('What is the parental leave policy?')
    assert.equal(r.status, 503)
    assert.equal(r.json.error, SAY.noKey)
    assert.equal((await h.ask('My payslip looks wrong')).json.answer, SAY.pay)
    await h.close()
  })
})
