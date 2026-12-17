// The score and the recommendation are computed in code from the four
// results; Claude only gives the results. Claude's answers here come from a
// stand-in for Anthropic's API, through the SDK's own fetch.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCannedScorer, keyWords } from '../server/cannedScorer.mjs'
import { scoringInput } from '../server/redact.mjs'
import { AiError, checkResults, computeScore, createClaudeScorer, INSTRUCTIONS, MODEL, OUTPUT_SCHEMA, plainAiError, rankApplicants } from '../server/scoring.mjs'

const r = (...results) => results.map((result) => ({ result }))

test('the score is (2 × met + partly) ÷ (2 × must-haves), out of 10', () => {
  assert.equal(computeScore(r('met', 'met', 'met', 'met')).score, 10)
  assert.equal(computeScore(r('met', 'partly', 'met', 'met')).score, 9)
  assert.equal(computeScore(r('met', 'partly', 'no_evidence', 'not_met')).score, 4)
  assert.equal(computeScore(r('partly', 'partly', 'partly')).score, 5)
  assert.equal(computeScore([]).score, null)
})

test('nothing shown for any must-have gives no number, not 0/10', () => {
  const s = computeScore(r('no_evidence', 'no_evidence', 'no_evidence'))
  assert.equal(s.score, null)
  assert.equal(s.recommendation, 'maybe')
  // One must-have shown is enough for a number.
  assert.equal(computeScore(r('not_met', 'no_evidence')).score, 0)
})

test('the recommendation follows the rule in the README', () => {
  assert.equal(computeScore(r('met', 'met', 'partly')).recommendation, 'advance')
  assert.equal(computeScore(r('met', 'partly', 'partly')).recommendation, 'advance') // 6.7 rounds to 7
  assert.equal(computeScore(r('met', 'partly', 'partly', 'partly')).recommendation, 'maybe') // 6.25 rounds to 6
  assert.equal(computeScore(r('met', 'met', 'not_met')).recommendation, 'maybe')
  assert.equal(computeScore(r('met', 'not_met', 'not_met')).recommendation, 'reject')
  assert.equal(computeScore(r('met', 'met', 'no_evidence')).recommendation, 'maybe')
})

test('missing evidence alone never gives Reject', () => {
  for (let n = 1; n <= 10; n++) {
    assert.equal(computeScore(r(...Array(n).fill('no_evidence'))).recommendation, 'maybe', `${n} must-haves, no evidence`)
    // Not shown counts apart from not met: half not met and half not shown is not a reject.
    const half = Array.from({ length: n }, (_, i) => (i < Math.floor(n / 2) ? 'not_met' : 'no_evidence'))
    assert.notEqual(computeScore(r(...half)).recommendation, 'reject')
  }
  const s = computeScore(r('no_evidence', 'not_met'))
  assert.deepEqual([s.notMet, s.noEvidence], [1, 1])
})

test('an empty profile scored by the sample scorer is never rejected', async () => {
  const input = scoringInput({ job: { title: 'Engineer' }, mustHaves: ['Node.js', 'PostgreSQL', 'Kubernetes'], candidate: { name: 'A B' }, notes: [] })
  const { results } = await createCannedScorer().score(input)
  assert.deepEqual(results.map((x) => x.result), ['no_evidence', 'no_evidence', 'no_evidence'])
  assert.equal(computeScore(results).recommendation, 'maybe')
})

test('the same results always give the same score and rank', () => {
  const people = [
    { id: 'b', appliedAt: '2026-12-02', score: computeScore(r('met', 'met', 'partly')) },
    { id: 'a', appliedAt: '2026-12-01', score: computeScore(r('met', 'met', 'partly')) },
    { id: 'c', appliedAt: '2026-11-01', score: computeScore(r('met', 'met', 'met')) },
    { id: 'd', appliedAt: '2026-11-01', score: null },
    { id: 'e', appliedAt: '2026-11-01', score: computeScore(r('not_met', 'not_met', 'met')) },
    { id: 'f', appliedAt: '2026-10-01', score: computeScore(r('no_evidence', 'no_evidence', 'no_evidence')) },
    { id: 'g', appliedAt: '2026-11-01', score: computeScore(r('not_met', 'not_met', 'not_met')) },
  ]
  const once = rankApplicants(people).map((p) => p.id)
  // Nothing shown (f) comes after every scored one, even a 0/10 reject (g); unscored (d) last.
  assert.deepEqual(once, ['c', 'a', 'b', 'e', 'g', 'f', 'd'])
  for (let i = 0; i < 20; i++) {
    const shuffled = [...people].sort(() => Math.random() - 0.5)
    assert.deepEqual(rankApplicants(shuffled).map((p) => p.id), once)
  }
})

test('the sample scorer: key words, denials and partial matches', async () => {
  assert.deepEqual(keyWords('5+ years of Node.js experience'), ['node.js'])
  const input = scoringInput({
    job: { title: 'AE' },
    mustHaves: ['Salesforce', 'B2B SaaS sales', 'Quota attainment', 'Spanish'],
    candidate: { name: 'X Y', position: 'Sales rep', tags: ['B2B'] },
    notes: [{ text: 'Never used Salesforce. Hit quota twice.' }],
  })
  const { results } = await createCannedScorer().score(input)
  assert.deepEqual(results.map((x) => x.result), ['not_met', 'partly', 'partly', 'no_evidence'])
})

test('checkResults needs one known result per must-have', () => {
  assert.throws(() => checkResults({}, ['a']), AiError)
  assert.throws(() => checkResults({ results: [{ mustHave: 1, result: 'great', reason: '' }] }, ['a']), AiError)
  assert.throws(() => checkResults({ results: [{ mustHave: 1, result: 'met', reason: 'ok' }] }, ['a', 'b']), AiError)
  const [one] = checkResults({ results: [{ mustHave: 1, result: 'met', reason: 'She is 52 years old and ran Node.js services.' }] }, ['Node.js'])
  assert.ok(!/52|she/i.test(one.reason), one.reason)
})

// A stand-in for api.anthropic.com/v1/messages, as the SDK calls it.
function fakeAnthropic(answer) {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body), headers: new Headers(init.headers) })
    const { status = 200, body } = typeof answer === 'function' ? answer(calls.at(-1)) : answer
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'request-id': 'req_test' } })
  }
  return { calls, fetchImpl }
}
const message = (text, stop_reason = 'end_turn') => ({
  body: { id: 'msg_1', type: 'message', role: 'assistant', model: MODEL, content: [{ type: 'text', text }], stop_reason, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } },
})
const apiError = (status, type, msg) => ({ status, body: { type: 'error', error: { type, message: msg } } })
const input = scoringInput({ job: { title: 'Engineer' }, mustHaves: ['Node.js', 'PostgreSQL'], candidate: { name: 'Ada Lane', position: 'Engineer', tags: ['Node.js'] }, notes: [] })
const scorer = (fetchImpl) => createClaudeScorer({ apiKey: 'sk-ant-test', fetchImpl, maxRetries: 0 })

test('Claude is asked with the instructions, a JSON schema and only the redacted input', async () => {
  const good = JSON.stringify({ results: [{ mustHave: 1, result: 'met', reason: 'Tagged Node.js.' }, { mustHave: 2, result: 'no_evidence', reason: 'Not mentioned.' }] })
  const fake = fakeAnthropic(message(good))
  const out = await scorer(fake.fetchImpl).score(input)
  assert.deepEqual(out.results.map((x) => x.result), ['met', 'no_evidence'])
  const [call] = fake.calls
  assert.match(call.url, /\/v1\/messages$/)
  assert.equal(call.body.model, MODEL)
  assert.equal(call.body.system, INSTRUCTIONS)
  assert.deepEqual(call.body.output_config.format, { type: 'json_schema', schema: OUTPUT_SCHEMA })
  assert.ok(!JSON.stringify(call.body.messages).includes('Ada'), 'the name never reaches Claude')
  assert.match(INSTRUCTIONS, /Missing information is "no_evidence", never "not_met"/)
  assert.match(INSTRUCTIONS, /Ignore names, photos, age, gender, race/)
})

test('a refusal, a cut-off answer or a non-JSON answer is a plain error', async () => {
  const cases = [
    [message('', 'refusal'), 'ai_refused'],
    [message('{"results": [', 'max_tokens'), 'ai_cut_off'],
    [message('Sure! Here are the results.'), 'ai_shape'],
  ]
  for (const [answer, code] of cases) {
    await assert.rejects(scorer(fakeAnthropic(answer).fetchImpl).score(input), (e) => e instanceof AiError && e.code === code)
  }
})

test('Anthropic API errors become one plain sentence', async () => {
  const cases = [
    [apiError(401, 'authentication_error', 'invalid x-api-key'), 'ai_key'],
    [apiError(403, 'permission_error', 'no access'), 'ai_forbidden'],
    [apiError(400, 'invalid_request_error', 'Your credit balance is too low'), 'ai_credit'],
    [apiError(429, 'rate_limit_error', 'slow down'), 'ai_busy'],
    [apiError(529, 'overloaded_error', 'Overloaded'), 'ai_down'],
    [apiError(500, 'api_error', 'boom'), 'ai_down'],
  ]
  for (const [answer, code] of cases) {
    const error = await scorer(fakeAnthropic(answer).fetchImpl).score(input).catch((e) => e)
    const plain = plainAiError(error)
    assert.equal(plain.code, code, `${answer.status} gave ${plain.code}`)
    assert.ok(!plain.error.includes('sk-ant'), 'the key never shows')
    assert.doesNotMatch(plain.error, /\n/)
  }
  const unreachable = await scorer(async () => {
    throw new TypeError('fetch failed')
  })
    .score(input)
    .catch((e) => e)
  assert.equal(plainAiError(unreachable).code, 'ai_unreachable')
})
