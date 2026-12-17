// Break it on purpose: each failure shows one plain sentence.
import assert from 'node:assert/strict'
import { afterEach, describe, test } from 'node:test'
import { DEMO_TRANSCRIPTS } from '../server/demoTranscripts.mjs'
import { startApp, writesTo } from './helpers.mjs'
import { ACCOUNT_IDS } from './seed.mjs'

const acme = DEMO_TRANSCRIPTS.find((t) => t.id === 'acme-pricing').text
const open = []
afterEach(async () => {
  while (open.length) await open.pop().close()
})
async function start(options) {
  const t = await startApp(options)
  open.push(t)
  return t
}
const problemsOf = async (t) => (await t.call('GET', '/api/meetings')).json.problems.map((p) => p.error)

describe('connections', () => {
  test('nothing connected', async () => {
    const t = await start({ fake: { crm: 'none', accounts: [] } })
    assert.deepEqual(await problemsOf(t), ['Connect Google Calendar and a CRM to see your meetings.', 'Connect HubSpot or Salesforce to match meetings to deals.'])
    const one = await t.call('GET', '/api/meetings/ev-acme-pricing')
    assert.equal(one.status, 409)
    assert.equal(one.json.error, 'Connect Google Calendar and a CRM to see your meetings.')
  })

  test('the calendar but no CRM: meetings listed, no deals', async () => {
    const t = await start({ fake: { crm: 'none' } })
    const r = await t.call('GET', '/api/meetings')
    assert.deepEqual(r.json.problems.map((p) => p.error), ['Connect HubSpot or Salesforce to match meetings to deals.'])
    assert.equal(r.json.meetings.length, 6)
    assert.ok(r.json.meetings.every((m) => m.deal === null))
  })

  test('an account to reconnect', async () => {
    const t = await start()
    t.truto.state.accounts.find((a) => a.id === ACCOUNT_IDS.hubspot).status = 'needs_reauth'
    assert.deepEqual(await problemsOf(t), ['Reconnect HubSpot on the Connections page.'])
    const accounts = await t.call('GET', '/api/accounts')
    assert.equal(accounts.json.apps.find((a) => a.key === 'hubspot').account.status, 'reconnect')
  })

  test('a meeting with no deal: the sentence, a summary without changes, and nothing to apply', async () => {
    const t = await start()
    const view = await t.call('GET', '/api/meetings/ev-juniper-coffee')
    assert.equal(view.json.noDeal, 'No deal found for this meeting.')
    await t.call('PUT', '/api/meetings/ev-juniper-coffee/transcript', { text: DEMO_TRANSCRIPTS.find((x) => x.id === 'juniper-coffee').text, source: 'demo' })
    const summary = await t.call('POST', '/api/meetings/ev-juniper-coffee/summary')
    assert.equal(summary.status, 200)
    assert.equal(summary.json.proposal.hasDeal, false)
    assert.deepEqual(summary.json.proposal.changes, [])
    assert.ok(summary.json.anthropicPrompt === undefined)
    assert.match(t.anthropic.state.calls[0].body.messages[0].content, /No deal is given\./)
    const apply = await t.call('POST', '/api/meetings/ev-juniper-coffee/apply', { changeIds: ['amount'] })
    assert.equal(apply.json.error, 'Pick a deal for this meeting, then write the summary again.')
  })
})

describe('Truto', () => {
  test('401: the API token', async () => {
    const t = await start({ token: 'wrong-token' })
    const r = await t.call('GET', '/api/meetings')
    assert.equal(r.status, 502)
    assert.equal(r.json.error, "Truto didn't accept the app's API token. Check TRUTO_API_TOKEN in the .env file, then restart the app.")
  })

  test('402: the plan', async () => {
    const t = await start({ fake: { faults: [{ path: '/proxy/deals', status: 402, times: Infinity }] } })
    assert.deepEqual(await problemsOf(t), ["Your Truto plan's limit is reached. Check your plan and usage in the Truto dashboard, then try again."])
  })

  test('429 from the app, again and again: wait a minute', async () => {
    const t = await start({ fake: { faults: [{ path: '/proxy/events', status: 429, remote: true, times: Infinity, headers: { 'Retry-After': '1' } }] } })
    const r = await t.call('GET', '/api/meetings')
    assert.deepEqual(r.json.problems.map((p) => p.error), ['Google Calendar is getting too many calls right now. Wait a minute, then try again.'])
  })

  test('429 truto_rate_limit_hold once: a wait, then the meetings', async () => {
    const hold = { statusCode: 429, error: 'Too Many Requests', message: 'Calls to this app are on hold', truto_error_code: 'truto_rate_limit_hold' }
    const t = await start({ fake: { faults: [{ path: '/proxy/events', status: 429, body: hold, headers: { 'Retry-After': '1' } }] } })
    const r = await t.call('GET', '/api/meetings')
    assert.deepEqual(r.json.problems, [])
    assert.equal(r.json.meetings.length, 6)
  })

  test('500 from Truto, again and again', async () => {
    const t = await start({ fake: { faults: [{ path: '/integrated-account', status: 503, times: Infinity }] } })
    const r = await t.call('GET', '/api/meetings')
    assert.equal(r.status, 502)
    assert.equal(r.json.error, "Truto isn't answering right now. Your data is safe. Try again in a minute.")
  })

  test('500 from HubSpot: on its side', async () => {
    const t = await start({ fake: { faults: [{ path: '/proxy/deals', status: 500, remote: true, times: Infinity }] } })
    assert.deepEqual(await problemsOf(t), ["HubSpot isn't answering right now. That's on HubSpot's side, and your data is safe. Try again in a few minutes."])
  })

  test('a write without the write scope', async () => {
    const t = await start()
    t.truto.state.accounts.find((a) => a.id === ACCOUNT_IDS.hubspot).scopes = ['crm.objects.deals.read']
    await t.call('PUT', '/api/meetings/ev-acme-pricing/transcript', { text: acme, source: 'demo' })
    await t.call('POST', '/api/meetings/ev-acme-pricing/summary')
    const r = await t.call('POST', '/api/meetings/ev-acme-pricing/apply', { changeIds: ['amount'] })
    assert.equal(
      r.json.results[0].error,
      "Couldn't save to HubSpot. HubSpot did not give the app all the access it needs. Reconnect HubSpot on the Connections page and allow everything it asks for."
    )
  })

  test('a failed write is tried again with a new key, since Truto keeps the error under the old one', async () => {
    const t = await start({ fake: { faults: [{ path: '/proxy/deals/301', method: 'PATCH', status: 400, remote: true }] } })
    await t.call('PUT', '/api/meetings/ev-acme-pricing/transcript', { text: acme, source: 'demo' })
    await t.call('POST', '/api/meetings/ev-acme-pricing/summary')
    const first = await t.call('POST', '/api/meetings/ev-acme-pricing/apply', { changeIds: ['amount'] })
    assert.equal(first.json.results[0].ok, false)
    const second = await t.call('POST', '/api/meetings/ev-acme-pricing/apply', { changeIds: ['amount'] })
    assert.equal(second.json.results[0].ok, true)
    const keys = writesTo(t.truto).map((w) => w.headers['idempotency-key'])
    assert.equal(keys.length, 2)
    assert.notEqual(keys[0], keys[1])
  })
})

describe('Claude', () => {
  const summarize = async (t) => {
    await t.call('PUT', '/api/meetings/ev-acme-pricing/transcript', { text: acme, source: 'demo' })
    return t.call('POST', '/api/meetings/ev-acme-pricing/summary')
  }
  test('no key', async () => {
    const t = await start({ anthropicKey: null })
    const accounts = await t.call('GET', '/api/accounts')
    assert.equal(accounts.json.aiReady, false)
    const r = await summarize(t)
    assert.equal(r.status, 409)
    assert.equal(r.json.error, 'Add ANTHROPIC_API_KEY to .env to write summaries.')
    assert.equal(t.anthropic.state.calls.length, 0)
  })
  test('a refused key', async () => {
    const t = await start({ anthropicKey: 'sk-ant-wrong' })
    assert.equal((await summarize(t)).json.error, 'The Anthropic API key was refused. Check ANTHROPIC_API_KEY in .env.')
  })
  test('overloaded', async () => {
    const t = await start({ claude: { faults: [{ status: 529 }] } })
    const r = await summarize(t)
    assert.equal(r.status, 502)
    assert.equal(r.json.error, 'Claude is busy. Try again in a minute.')
  })
  test('a refusal', async () => {
    const t = await start({ claude: { faults: [{ stopReason: 'refusal' }] } })
    assert.equal((await summarize(t)).json.error, 'Claude declined to summarize this transcript.')
  })
  test('an answer that cannot be read', async () => {
    const t = await start({ claude: { faults: [{ text: 'not json' }] } })
    assert.equal((await summarize(t)).json.error, "Claude's answer could not be read. Try again.")
  })
  test('the summary before a failure stays', async () => {
    const t = await start({ claude: { faults: [{ status: 500, times: 0 }] } })
    const first = await summarize(t)
    assert.equal(first.status, 200)
    t.anthropic.close()
    const again = await t.call('POST', '/api/meetings/ev-acme-pricing/summary')
    assert.equal(again.status, 502)
    const view = await t.call('GET', '/api/meetings/ev-acme-pricing')
    assert.equal(view.json.proposal.id, first.json.proposal.id)
  })
  test('a quote that is not in the transcript drops its change', async () => {
    const t = await start({
      claude: {
        respond: () => ({
          summary: 'A call.',
          next_steps: [],
          risks: [],
          changes: { stage: null, amount: { value: 99000, why: 'They will pay $99,000.' }, close_date: { value: '2027-01-15', why: 'we need to sign by   January 15' }, next_step: null },
          contacts: [],
        }),
      },
    })
    const r = await summarize(t)
    assert.deepEqual(r.json.proposal.changes.map((c) => c.id), ['closeDate'])
    assert.deepEqual(r.json.proposal.dropped, [{ label: 'Amount', reason: 'Quote not found in the transcript' }])
  })
})

describe('the transcript', () => {
  test('empty', async () => {
    const t = await start()
    const r = await t.call('PUT', '/api/meetings/ev-acme-pricing/transcript', { text: '  ', source: 'paste' })
    assert.equal(r.status, 400)
    assert.equal(r.json.error, 'The transcript is empty.')
  })
  test('very long', async () => {
    const t = await start()
    const r = await t.call('PUT', '/api/meetings/ev-acme-pricing/transcript', { text: 'word '.repeat(50_000), source: 'upload', name: 'call.txt' })
    assert.equal(r.status, 400)
    assert.equal(r.json.error, 'This transcript is too long: 250,000 characters. The limit is 200,000.')
    assert.equal(t.anthropic.state.calls.length, 0)
  })
  test('too big to even read', async () => {
    const t = await start()
    const r = await t.call('PUT', '/api/meetings/ev-acme-pricing/transcript', { text: 'x'.repeat(1_200_000), source: 'paste' })
    assert.equal(r.status, 413)
    assert.equal(r.json.error, 'This transcript is too long. The limit is 200,000 characters.')
  })
})
