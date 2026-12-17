// The summary call to Claude: which key and address it uses, what it sends,
// and each failure in one plain sentence.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, afterEach, before, describe, test } from 'node:test'
import { AI_ERRORS, FALLBACK_BETA, MAX_TRANSCRIPT_CHARS, MODEL, checkTranscript, createAi } from '../server/ai.mjs'
import { DEMO_TRANSCRIPTS } from '../server/demoTranscripts.mjs'
import { DEMO_KEY, startFakeAnthropic } from './fake-anthropic.mjs'

const acme = DEMO_TRANSCRIPTS.find((t) => t.id === 'acme-pricing').text
const meeting = { title: 'Acme Logistics pricing call', start: '2026-12-15T15:00:00.000Z', attendees: [{ email: 'dana.reyes@acmelogistics.com' }] }
const deal = { name: 'Acme Logistics: 50 seats', stage: 'presentationscheduled', amount: 24000, closeDate: '2027-01-31', nextStep: 'Send the pricing sheet' }
const stages = [
  { id: 'presentationscheduled', label: 'Presentation Scheduled' },
  { id: 'decisionmakerboughtin', label: 'Decision Maker Bought-In' },
]
const ask = (ai, transcript = acme) => ai.summarize({ transcript, meeting, deal, stages, crmLabel: 'HubSpot', today: '2026-12-16', knownEmails: ['dana.reyes@acmelogistics.com'] })

// Credentials the computer may hold, which the app must never use.
const STRAY = {
  ANTHROPIC_API_KEY: 'sk-ant-stray-env-key',
  ANTHROPIC_AUTH_TOKEN: 'stray-env-auth-token',
  ANTHROPIC_PROFILE: 'stray-profile',
}
let saved
let profileDir
let stray
before(async () => {
  // A second stand-in at ANTHROPIC_BASE_URL: nothing may reach it.
  stray = await startFakeAnthropic()
  profileDir = mkdtempSync(join(tmpdir(), 'anthropic-profile-'))
  writeFileSync(join(profileDir, 'config.json'), JSON.stringify({ profiles: { 'stray-profile': { api_key: 'sk-ant-stray-profile-key' } } }))
  saved = { ...process.env }
  Object.assign(process.env, STRAY, { ANTHROPIC_BASE_URL: stray.url, ANTHROPIC_CONFIG_DIR: profileDir })
})
after(async () => {
  for (const name of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_PROFILE', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_CONFIG_DIR']) {
    if (name in saved) process.env[name] = saved[name]
    else delete process.env[name]
  }
  rmSync(profileDir, { recursive: true, force: true })
  await stray.close()
})
const open = []
afterEach(async () => {
  while (open.length) await open.pop().close()
})
async function claude(options) {
  const fake = await startFakeAnthropic(options)
  open.push(fake)
  return fake
}
const config = (fake, extra = {}) => ({ anthropicKey: DEMO_KEY, anthropicUrl: fake.url, anthropicRetries: 0, ...extra })

describe('credentials', () => {
  test('with no key in the config: the "Add ANTHROPIC_API_KEY" sentence, and no call at all, though the computer has a key, a token and a profile', async () => {
    const ai = createAi({ anthropicKey: null, anthropicUrl: stray.url })
    assert.equal(ai.hasKey(), false)
    await assert.rejects(ask(ai), (e) => e.code === 'no_key' && e.message === 'Add ANTHROPIC_API_KEY to .env to write summaries.')
    assert.equal(stray.state.calls.length, 0)
  })

  test('with a key in the config: only that key, sent only to the configured address', async () => {
    const fake = await claude()
    const out = await ask(createAi(config(fake)))
    assert.equal(out.changes.amount.value, 30000)
    assert.equal(fake.state.calls.length, 1)
    const { headers, key } = fake.state.calls[0]
    assert.equal(key, DEMO_KEY)
    for (const value of Object.values(headers)) {
      for (const secret of [STRAY.ANTHROPIC_API_KEY, STRAY.ANTHROPIC_AUTH_TOKEN, 'sk-ant-stray-profile-key']) assert.ok(!String(value).includes(secret))
    }
    if (headers.authorization) assert.equal(headers.authorization, `Bearer ${DEMO_KEY}`)
    assert.equal(stray.state.calls.length, 0)
  })
})

describe('the request', () => {
  test('Opus 5.5, server-side fallback, a JSON schema, the transcript and the deal', async () => {
    const fake = await claude()
    await ask(createAi(config(fake)))
    const { body, headers } = fake.state.calls[0]
    assert.equal(body.model, MODEL)
    assert.equal(body.fallbacks, 'default')
    assert.ok(String(headers['anthropic-beta']).split(',').map((s) => s.trim()).includes(FALLBACK_BETA))
    assert.equal(body.output_config.format.type, 'json_schema')
    assert.ok(body.max_tokens > 0)
    const prompt = body.messages[0].content
    assert.match(prompt, /<transcript>\n[\s\S]*Finance approved the budget/)
    assert.match(prompt, /Stage ids: presentationscheduled \(Presentation Scheduled\), decisionmakerboughtin/)
    assert.match(prompt, /Already in HubSpot: dana\.reyes@acmelogistics\.com/)
    assert.equal(body.temperature, undefined)
  })
})

describe('failures, each one sentence', () => {
  const cases = [
    ['a refused key', { faults: [{ status: 401 }] }, 'bad_key'],
    ['a key without access', { faults: [{ status: 403 }] }, 'bad_key'],
    ['too many calls', { faults: [{ status: 429, headers: { 'retry-after': '1' } }] }, 'busy'],
    ['overloaded', { faults: [{ status: 529 }] }, 'busy'],
    ['a server error', { faults: [{ status: 500 }] }, 'busy'],
    ['a refusal', { faults: [{ stopReason: 'refusal' }] }, 'refused'],
    ['an answer cut short', { faults: [{ stopReason: 'max_tokens' }] }, 'cut_short'],
    ['an answer that is not JSON', { faults: [{ text: 'Sure! Here is the summary.' }] }, 'unreadable'],
    ['JSON of the wrong shape', { faults: [{ text: '{"summary": 3}' }] }, 'unreadable'],
    ['a bad request', { faults: [{ status: 400 }] }, 'failed'],
  ]
  for (const [name, options, code] of cases) {
    test(name, async () => {
      const fake = await claude(options)
      await assert.rejects(ask(createAi(config(fake))), (e) => e.code === code && e.message === AI_ERRORS[code])
    })
  }

  test('no answer in time', async () => {
    const fake = await claude({ faults: [{ hang: true }] })
    await assert.rejects(ask(createAi(config(fake, { anthropicTimeoutMs: 300 }))), (e) => e.code === 'timeout' && e.message === AI_ERRORS.timeout)
  })

  test('Claude cannot be reached', async () => {
    const fake = await startFakeAnthropic()
    const url = fake.url
    await fake.close()
    await assert.rejects(ask(createAi({ anthropicKey: DEMO_KEY, anthropicUrl: url, anthropicRetries: 0 })), (e) => e.code === 'unreachable' && e.message === AI_ERRORS.unreachable)
  })

  test('the error details never hold the key', async () => {
    const fake = await claude({ faults: [{ status: 401 }] })
    await assert.rejects(ask(createAi(config(fake))), (e) => !JSON.stringify([e.message, e.details]).includes(DEMO_KEY))
  })
})

describe('the transcript', () => {
  test('empty', () => {
    assert.throws(() => checkTranscript('   \n'), { message: 'The transcript is empty.' })
  })
  test('too long, with its length and the limit', async () => {
    const text = 'a'.repeat(MAX_TRANSCRIPT_CHARS + 1)
    assert.throws(() => checkTranscript(text), { message: 'This transcript is too long: 200,001 characters. The limit is 200,000.' })
    const fake = await claude()
    await assert.rejects(ask(createAi(config(fake)), text), (e) => e.code === 'transcript_too_long')
    assert.equal(fake.state.calls.length, 0)
  })
  test('exactly at the limit is sent', () => {
    assert.equal(checkTranscript('a'.repeat(MAX_TRANSCRIPT_CHARS)).length, MAX_TRANSCRIPT_CHARS)
  })
})
