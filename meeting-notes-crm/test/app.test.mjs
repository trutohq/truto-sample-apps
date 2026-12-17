// The whole flow through the app's API, against the stand-ins: meetings
// matched to deals, a transcript, a summary, and only the ticked changes
// written. HubSpot first, then Salesforce.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, test } from 'node:test'
import { DEMO_TRANSCRIPTS } from '../server/demoTranscripts.mjs'
import { DEMO_KEY } from './fake-anthropic.mjs'
import { VALID_TOKEN } from './fake-truto.mjs'
import { startApp, writesTo } from './helpers.mjs'
import { ACCOUNT_IDS, seedAccount } from './seed.mjs'

const transcript = (id) => DEMO_TRANSCRIPTS.find((t) => t.id === id).text
const open = []
afterEach(async () => {
  while (open.length) await open.pop().close()
})
async function start(options) {
  const t = await startApp(options)
  open.push(t)
  return t
}
// Saves a demo transcript and writes the summary: answers the meeting view.
async function summarize(t, eventId, transcriptId) {
  const saved = await t.call('PUT', `/api/meetings/${eventId}/transcript`, { text: transcript(transcriptId), source: 'demo' })
  assert.equal(saved.status, 200, saved.text)
  const r = await t.call('POST', `/api/meetings/${eventId}/summary`)
  assert.equal(r.status, 200, r.text)
  return r.json
}
const hubspotDeal = (t, id) => t.truto.state.accounts.find((a) => a.id === ACCOUNT_IDS.hubspot).data.deals.find((d) => d.id === id)
const salesforceData = (t) => t.truto.state.accounts.find((a) => a.id === ACCOUNT_IDS.salesforce).data

describe('meetings', () => {
  test('the past week, with someone from outside, newest first, matched to deals', async () => {
    const t = await start()
    const r = await t.call('GET', '/api/meetings')
    assert.equal(r.status, 200)
    assert.deepEqual(r.json.problems, [])
    assert.deepEqual(
      r.json.meetings.map((m) => [m.id, m.deal?.id ?? null]),
      [
        ['ev-acme-pricing', '301'],
        ['ev-brightwave-security', '302'],
        ['ev-brightwave-demo', '302'],
        ['ev-juniper-coffee', null],
        ['ev-cedarpine-intro', '303'],
        ['ev-fjord-oslo', '304'],
      ]
    )
    // Brightwave's people, without the colleague from relaybase.io.
    assert.deepEqual(r.json.meetings[2].people, ['Tom Okafor', 'Ines Duarte'])
    assert.ok(r.json.meetings.every((m) => m.status === 'No transcript'))
  })

  test('a meeting matched by domain only, and one with an open and a closed deal', async () => {
    const t = await start()
    const cedar = await t.call('GET', '/api/meetings/ev-cedarpine-intro')
    assert.equal(cedar.json.matchedBy, 'domain')
    const fjord = await t.call('GET', '/api/meetings/ev-fjord-oslo')
    assert.equal(fjord.json.deal.id, '304')
    assert.deepEqual(fjord.json.otherDeals, [{ id: '305', name: 'Fjord Freight: pilot' }])
  })

  test('the deal shows HubSpot\'s values in one shape: amount a number, close date a UTC day, the stage by its label', async () => {
    const t = await start()
    const r = await t.call('GET', '/api/meetings/ev-acme-pricing')
    assert.deepEqual(r.json.deal, {
      id: '301',
      name: 'Acme Logistics: 50 seats',
      stage: 'presentationscheduled',
      stageLabel: 'Presentation Scheduled',
      amount: 24000,
      closeDate: '2027-01-31',
      nextStep: 'Send the pricing sheet',
      accountName: 'Acme Logistics',
    })
  })

  test('picking another deal: only one of the connected CRM', async () => {
    const t = await start()
    assert.equal((await t.call('PUT', '/api/meetings/ev-fjord-oslo/deal', { dealId: '006A00000000004AAA' })).status, 400)
    const r = await t.call('PUT', '/api/meetings/ev-fjord-oslo/deal', { dealId: '305' })
    assert.equal(r.status, 200)
    assert.equal(r.json.deal.id, '305')
    assert.equal(r.json.matchedBy, 'picked')
  })

  test('a meeting not in the past 7 days: 404 with a sentence', async () => {
    const t = await start()
    const r = await t.call('GET', '/api/meetings/ev-fjord-pilot-review')
    assert.equal(r.status, 404)
    assert.equal(r.json.error, 'This meeting is not in the past 7 days of your calendar.')
  })
})

describe('HubSpot: summary and apply', () => {
  test('the summary proposes each change with now, proposed and a quote', async () => {
    const t = await start()
    const view = await summarize(t, 'ev-acme-pricing', 'acme-pricing')
    const changes = Object.fromEntries(view.proposal.changes.map((c) => [c.id, c]))
    assert.deepEqual(Object.keys(changes), ['stage', 'amount', 'closeDate', 'nextStep', 'contact:priya.shah@acmelogistics.com'])
    assert.equal(changes.stage.beforeText, 'Presentation Scheduled')
    assert.equal(changes.stage.afterText, 'Decision Maker Bought-In')
    assert.deepEqual([changes.amount.before, changes.amount.after], [24000, 30000])
    assert.deepEqual([changes.closeDate.before, changes.closeDate.after], ['2027-01-31', '2027-01-15'])
    assert.equal(changes['contact:priya.shah@acmelogistics.com'].label, 'New contact')
    assert.equal(view.proposal.summary.length > 0, true)
    assert.ok(view.proposal.risks.length > 0)
    assert.deepEqual(view.proposal.dropped, [])
    // Nothing is written by a summary.
    assert.deepEqual(writesTo(t.truto), [])
  })

  test('only the ticked changes are written: 2 of 5', async () => {
    const t = await start()
    await summarize(t, 'ev-acme-pricing', 'acme-pricing')
    const r = await t.call('POST', '/api/meetings/ev-acme-pricing/apply', { changeIds: ['amount', 'contact:priya.shah@acmelogistics.com'] })
    assert.equal(r.status, 200, r.text)
    assert.deepEqual(r.json.results, [
      { id: 'amount', ok: true },
      { id: 'contact:priya.shah@acmelogistics.com', ok: true },
    ])
    const writes = writesTo(t.truto)
    assert.deepEqual(
      writes.map((w) => [w.method, w.path]),
      [
        ['PATCH', '/proxy/deals/301'],
        ['POST', '/proxy/contacts'],
      ]
    )
    assert.deepEqual(writes[0].body, { properties: { amount: '30000' } })
    assert.equal(writes[1].body.associations[0].to.id, '301')
    assert.equal(writes[1].body.associations[0].types[0].associationTypeId, 4)
    const deal = hubspotDeal(t, '301')
    assert.equal(deal.properties.amount, '30000')
    assert.equal(deal.properties.dealstage, 'presentationscheduled')
    assert.equal(deal.properties.closedate, '2027-01-31T17:00:00.000Z')
    assert.ok(writes.every((w) => w.headers['idempotency-key']))
    // The page shows what was applied.
    const applied = r.json.view.proposal.changes.filter((c) => c.applied).map((c) => c.id)
    assert.deepEqual(applied, ['amount', 'contact:priya.shah@acmelogistics.com'])
    assert.equal(r.json.view.deal.amount, 30000)
    const list = await t.call('GET', '/api/meetings')
    assert.equal(list.json.meetings[0].status, 'Changes applied')
  })

  test('apply the same changes twice: written once', async () => {
    const t = await start()
    await summarize(t, 'ev-acme-pricing', 'acme-pricing')
    await t.call('POST', '/api/meetings/ev-acme-pricing/apply', { changeIds: ['amount'] })
    const again = await t.call('POST', '/api/meetings/ev-acme-pricing/apply', { changeIds: ['amount'] })
    assert.deepEqual(again.json.results, [{ id: 'amount', ok: true, already: true }])
    assert.equal(writesTo(t.truto).length, 1)
  })

  test('apply A, then B, on the same summary: both values are in the CRM, under two keys', async () => {
    const t = await start()
    await summarize(t, 'ev-acme-pricing', 'acme-pricing')
    await t.call('POST', '/api/meetings/ev-acme-pricing/apply', { changeIds: ['amount'] })
    const r = await t.call('POST', '/api/meetings/ev-acme-pricing/apply', { changeIds: ['stage', 'nextStep'] })
    assert.deepEqual(r.json.results, [
      { id: 'stage', ok: true },
      { id: 'nextStep', ok: true },
    ])
    const deal = hubspotDeal(t, '301')
    assert.equal(deal.properties.amount, '30000')
    assert.equal(deal.properties.dealstage, 'decisionmakerboughtin')
    assert.equal(deal.properties.hs_next_step, 'Send the order form and DPA by Friday')
    const keys = writesTo(t.truto).map((w) => w.headers['idempotency-key'])
    assert.equal(keys.length, 2)
    assert.notEqual(keys[0], keys[1])
  })

  test('a field changed in HubSpot since the summary is not written, and says so; the others are', async () => {
    const t = await start()
    await summarize(t, 'ev-acme-pricing', 'acme-pricing')
    hubspotDeal(t, '301').properties.closedate = '2027-02-15T17:00:00.000Z'
    const r = await t.call('POST', '/api/meetings/ev-acme-pricing/apply', { changeIds: ['closeDate', 'amount'] })
    assert.deepEqual(r.json.results, [
      { id: 'amount', ok: true },
      { id: 'closeDate', ok: false, error: "The deal's close date changed in HubSpot since the summary. Write the summary again." },
    ])
    assert.deepEqual(writesTo(t.truto)[0].body, { properties: { amount: '30000' } })
  })

  test('nothing ticked, a change not in the summary, or no summary: refused with a sentence', async () => {
    const t = await start()
    const none = await t.call('POST', '/api/meetings/ev-acme-pricing/apply', { changeIds: [] })
    assert.equal(none.json.error, 'Tick at least one change to apply.')
    const first = await t.call('POST', '/api/meetings/ev-acme-pricing/apply', { changeIds: ['amount'] })
    assert.equal(first.json.error, 'Write the summary first.')
    await summarize(t, 'ev-acme-pricing', 'acme-pricing')
    const forged = await t.call('POST', '/api/meetings/ev-acme-pricing/apply', { changeIds: ['amount', 'contact:boss@evil.example'] })
    assert.equal(forged.status, 400)
    assert.deepEqual(writesTo(t.truto), [])
  })

  test('a new transcript drops the old summary', async () => {
    const t = await start()
    await summarize(t, 'ev-acme-pricing', 'acme-pricing')
    const r = await t.call('PUT', '/api/meetings/ev-acme-pricing/transcript', { text: 'Dana: hello again.', source: 'paste' })
    assert.equal(r.json.proposal, null)
    assert.equal(r.json.transcript.text, 'Dana: hello again.')
  })

  test('a summary for another CRM account is not applied', async () => {
    const t = await start()
    await summarize(t, 'ev-acme-pricing', 'acme-pricing')
    // HubSpot is disconnected in Truto and Salesforce connected instead.
    t.truto.state.accounts = t.truto.state.accounts.filter((a) => a.id !== ACCOUNT_IDS.hubspot)
    t.truto.state.accounts.push(seedAccount('salesforce', Date.parse('2026-12-16T09:00:00.000Z')))
    await t.call('GET', '/api/meetings')
    const view = await t.call('GET', '/api/meetings/ev-acme-pricing')
    assert.equal(view.json.proposal, null)
    const r = await t.call('POST', '/api/meetings/ev-acme-pricing/apply', { changeIds: ['amount'] })
    assert.equal(r.status, 409)
    assert.equal(r.json.error, 'These changes were written for another Salesforce account. Write the summary again.')
    assert.deepEqual(writesTo(t.truto), [])
  })

  test('Disconnect forgets the summaries and picks kept for that account', async () => {
    const t = await start()
    await summarize(t, 'ev-acme-pricing', 'acme-pricing')
    await t.call('PUT', '/api/meetings/ev-fjord-oslo/deal', { dealId: '305' })
    const r = await t.call('DELETE', `/api/accounts/${ACCOUNT_IDS.hubspot}`)
    assert.equal(r.status, 200)
    const kept = JSON.parse(readFileSync(join(t.dir, 'meetings.json'), 'utf8'))
    assert.deepEqual(kept.proposals, {})
    assert.deepEqual(kept.picks, {})
    // The transcript belongs to the calendar's meeting, and stays.
    assert.equal(Object.keys(kept.transcripts).length, 1)
  })

  test('the token and the key are never in an answer, a log or the saved file', async () => {
    const t = await start()
    await summarize(t, 'ev-acme-pricing', 'acme-pricing')
    const answers = [await t.call('GET', '/api/accounts'), await t.call('GET', '/api/meetings'), await t.call('GET', '/api/meetings/ev-acme-pricing'), await t.call('POST', '/api/link-token', {})]
    const everything = [...answers.map((a) => a.text), ...t.logs, readFileSync(join(t.dir, 'meetings.json'), 'utf8')].join('\n')
    assert.ok(!everything.includes(VALID_TOKEN))
    assert.ok(!everything.includes(DEMO_KEY))
  })
})

describe('Salesforce: summary and apply', () => {
  test('the stage by its picklist value, the contact on the account with a last name', async () => {
    const t = await start({ fake: { crm: 'salesforce' } })
    const list = await t.call('GET', '/api/meetings')
    assert.equal(list.json.meetings[0].deal.id, '006A00000000001AAA')
    const view = await summarize(t, 'ev-acme-pricing', 'acme-pricing')
    assert.equal(view.crm.contactsOnDeal, false)
    const changes = Object.fromEntries(view.proposal.changes.map((c) => [c.id, c]))
    assert.equal(changes.stage.after, 'Id. Decision Makers')
    assert.deepEqual([changes.amount.before, changes.closeDate.before], [24000, '2027-01-31'])
    assert.equal(changes['contact:priya.shah@acmelogistics.com'].label, 'New contact on Acme Logistics')

    const r = await t.call('POST', '/api/meetings/ev-acme-pricing/apply', { changeIds: ['stage', 'amount', 'closeDate', 'contact:priya.shah@acmelogistics.com'] })
    assert.ok(r.json.results.every((x) => x.ok), r.text)
    const writes = writesTo(t.truto)
    assert.deepEqual(writes[0].body, { Amount: 30000, CloseDate: '2027-01-15', StageName: 'Id. Decision Makers' })
    assert.deepEqual(writes[1].body, { Email: 'priya.shah@acmelogistics.com', LastName: 'Shah', FirstName: 'Priya', AccountId: '001A00000000001AAA' })
    const data = salesforceData(t)
    assert.equal(data.opportunities[0].StageName, 'Id. Decision Makers')
    assert.ok(data.contacts.some((c) => c.Email === 'priya.shah@acmelogistics.com' && c.AccountId === '001A00000000001AAA'))
    assert.equal(r.json.view.deal.closeDate, '2027-01-15')
  })

  test('Cedar & Pine, matched by the account website, gets a stage, an amount and a contact', async () => {
    const t = await start({ fake: { crm: 'salesforce' } })
    const view = await summarize(t, 'ev-cedarpine-intro', 'cedarpine-intro')
    assert.equal(view.matchedBy, 'domain')
    assert.deepEqual(
      view.proposal.changes.map((c) => c.id),
      ['stage', 'amount', 'nextStep', 'contact:maya@cedarpine.co']
    )
  })

  test('a stage Salesforce refuses comes back as one sentence on its row', async () => {
    const t = await start({ fake: { crm: 'salesforce' } })
    await summarize(t, 'ev-acme-pricing', 'acme-pricing')
    // The stage was made inactive in Salesforce since the summary.
    salesforceData(t).stages.find((s) => s.ApiName === 'Id. Decision Makers').IsActive = false
    const r = await t.call('POST', '/api/meetings/ev-acme-pricing/apply', { changeIds: ['stage'] })
    assert.equal(r.json.results[0].ok, false)
    assert.equal(r.json.results[0].error, "Couldn't save to Salesforce. Salesforce refused this request. Try again; if it keeps happening, the details say why.")
  })
})

describe('the demo pieces', () => {
  test('the five demo transcripts are offered', async () => {
    const t = await start()
    const r = await t.call('GET', '/api/demo/transcripts')
    assert.equal(r.json.transcripts.length, 5)
  })
  test('Connect in the demo only', async () => {
    const t = await start()
    assert.equal((await t.call('POST', '/api/demo/connect', { integration: 'hubspot' })).status, 404)
  })
})
