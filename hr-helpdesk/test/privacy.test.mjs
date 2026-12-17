// The server's log holds methods, paths and statuses only: never a name, a
// question, a balance, an employee id, the Truto token or the AI key.
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import Anthropic from '@anthropic-ai/sdk'
import { startFakeAnthropic, text, toolUse, VALID_AI_KEY } from './fake-anthropic.mjs'
import { VALID_TOKEN } from './fake-truto.mjs'
import { ASKER, COLLEAGUE, startApp } from './helpers.mjs'

const running = []
after(() => Promise.all(running.map((r) => r.close())))

const SECRET_QUESTION = 'Zanzibar-question: how many vacation days do I have left?'

function assertClean(logs, extra = []) {
  const all = logs.join('\n')
  const banned = [VALID_TOKEN, VALID_AI_KEY, 'Priya', 'Raman', COLLEAGUE.firstName, 'Zanzibar', 'paycheck', 'Vacation', 'docs.google.com', `/${ASKER}`, `=${ASKER}`, ...extra]
  for (const word of banned) assert.equal(all.includes(word), false, `the log holds "${word}":\n${all}`)
  for (const line of logs) assert.match(line, /^(?:truto [A-Z]+ \/[\w/:-]+ (?:\d{3}|no answer)|[A-Z]+ \/api\/[\w/:-]+ \d{3})$/, line)
}

test('a demo session leaves no personal data or secret in the log', async () => {
  const r = await startApp()
  running.push(r)
  await r.call('GET', '/api/accounts')
  await r.call('GET', '/api/employees')
  await r.ask(SECRET_QUESTION)
  await r.ask('My paycheck is short')
  await r.ask(`How much leave does ${COLLEAGUE.name} have?`)
  await r.ask('How long is parental leave?')
  await r.call('GET', '/api/inbox')
  await r.call('POST', '/api/link-token', { integration: 'googledrive' })
  await r.call('DELETE', '/api/accounts/ia_bamboohr_1')
  assert.ok(r.logs.length > 10)
  assertClean(r.logs, ['trtlnk_', 'ia_bamboohr_1'])
})

test('with the AI, neither the key nor what it said reaches the log', async () => {
  const fake = await startFakeAnthropic({
    script: (_body, turn) => (turn === 0 ? toolUse('t1', 'my_time_off') : text('Priya, you have 12 days of Vacation left.')),
  })
  running.push(fake)
  const client = new Anthropic({ apiKey: VALID_AI_KEY, baseURL: fake.url, maxRetries: 0 })
  const r = await startApp({ app: { assistant: undefined, anthropic: client } })
  running.push(r)
  const answer = await r.ask(SECRET_QUESTION)
  assert.equal(answer.status, 200)
  assert.equal(r.logs.includes('truto GET /proxy/time_off_balances 200'), true)
  assertClean(r.logs)
})

test('an unexpected error logs its kind only', async () => {
  const r = await startApp({ app: { assistant: { answer: async () => { throw new Error('Priya Raman has 12 days') } } } })
  running.push(r)
  const answer = await r.ask('How long is parental leave?')
  assert.equal(answer.status, 500)
  assert.equal(answer.text.includes('Priya'), false)
  assert.equal(r.logs.includes('Unexpected error: Error'), true)
  assertClean(r.logs.filter((l) => l !== 'Unexpected error: Error'))
})
