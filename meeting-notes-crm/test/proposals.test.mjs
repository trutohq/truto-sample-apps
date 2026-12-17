// The server's checks on what Claude proposed, one by one.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { isRealDate, normalize, sameValue } from '../server/crm/fields.mjs'
import { NO_DEAL, matchMeeting } from '../server/matching.mjs'
import { QUOTE_NOT_FOUND, buildProposal, quoteInTranscript } from '../server/proposals.mjs'

const HUBSPOT = { label: 'HubSpot', contactsOnDeal: true, needsLastName: false }
const SALESFORCE = { label: 'Salesforce', contactsOnDeal: false, needsLastName: true }
const STAGES = [
  { id: 'qualifiedtobuy', label: 'Qualified To Buy' },
  { id: 'decisionmakerboughtin', label: 'Decision Maker Bought-In' },
]
const DEAL = { id: '301', stage: 'qualifiedtobuy', amount: '24000', closeDate: '2027-01-31T17:00:00.000Z', nextStep: 'Send the pricing sheet', accountId: '101', accountName: 'Acme Logistics' }
const TRANSCRIPT = `Priya: We’re ready to sign — the budget is $30,000.
Priya: We need to sign by January 15.
Priya: Please loop in Dana, dana@acme.example, from legal.`

const output = (changes = {}, contacts = []) => ({
  summary: 'A call.',
  next_steps: [],
  risks: [],
  changes: { stage: null, amount: null, close_date: null, next_step: null, ...changes },
  contacts,
})
const build = (o, extra = {}) => buildProposal({ output: o, transcript: TRANSCRIPT, deal: DEAL, stages: STAGES, crm: HUBSPOT, crmAccountId: 'ia-1', ...extra })

describe('the quote check', () => {
  test('a quote is found despite case, spacing, curly quotes and its own quote marks', () => {
    assert.equal(quoteInTranscript('"We\'re ready to sign"', TRANSCRIPT), true)
    assert.equal(quoteInTranscript('need to   sign by JANUARY 15...', TRANSCRIPT), true)
  })
  test('a made-up or empty quote is not found', () => {
    assert.equal(quoteInTranscript('We will pay $99,000', TRANSCRIPT), false)
    assert.equal(quoteInTranscript('""', TRANSCRIPT), false)
    assert.equal(quoteInTranscript(undefined, TRANSCRIPT), false)
  })
  test('a change whose quote is not in the transcript is dropped with the reason', () => {
    const p = build(output({ amount: { value: 30000, why: 'the budget is $30,000' }, close_date: { value: '2027-01-15', why: 'They said mid January.' } }))
    assert.deepEqual(p.changes.map((c) => c.id), ['amount'])
    assert.deepEqual(p.dropped, [{ label: 'Close date', reason: QUOTE_NOT_FOUND }])
  })
  test('a contact whose quote is not in the transcript is dropped', () => {
    const p = build(output({}, [{ email: 'dana@acme.example', first_name: 'Dana', last_name: 'Ruiz', why: 'Dana runs legal.' }]))
    assert.deepEqual(p.changes, [])
    assert.deepEqual(p.dropped, [{ label: 'New contact: dana@acme.example', reason: QUOTE_NOT_FOUND }])
  })
})

describe('each field', () => {
  test('a stage given by its label becomes its id, with both labels shown', () => {
    const p = build(output({ stage: { value: 'decision maker bought-in', why: 'ready to sign' } }))
    assert.equal(p.changes[0].after, 'decisionmakerboughtin')
    assert.equal(p.changes[0].beforeText, 'Qualified To Buy')
    assert.equal(p.changes[0].afterText, 'Decision Maker Bought-In')
  })
  test('a stage outside the pipeline is dropped', () => {
    const p = build(output({ stage: { value: 'closedwon', why: 'ready to sign' } }))
    assert.deepEqual(p.dropped, [{ label: 'Stage', reason: `"closedwon" is not a stage of this deal's pipeline` }])
  })
  test('an amount of 0 and a date that does not exist are dropped', () => {
    const p = build(output({ amount: { value: 0, why: 'budget' }, close_date: { value: '2027-02-30', why: 'sign by January 15' } }))
    assert.deepEqual(p.dropped.map((d) => d.label), ['Amount', 'Close date'])
  })
  test('a next step over 255 characters is dropped', () => {
    const p = build(output({ next_step: { value: 'x'.repeat(256), why: 'loop in Dana' } }))
    assert.equal(p.dropped[0].reason, 'the next step must have 1 to 255 characters')
  })
  test('a value equal to the current one is no change: "24000" is 24000, and the close datetime is its UTC day', () => {
    const p = build(output({ amount: { value: 24000, why: 'budget' }, close_date: { value: '2027-01-31', why: 'sign by' }, stage: { value: 'qualifiedtobuy', why: 'ready' } }))
    assert.deepEqual(p.changes, [])
    assert.deepEqual(p.dropped, [])
  })
  test('no deal: no changes at all', () => {
    const p = build(output({ amount: { value: 30000, why: 'the budget is $30,000' } }), { deal: null })
    assert.equal(p.dealId, null)
    assert.deepEqual(p.changes, [])
  })
})

describe('contacts', () => {
  const dana = { email: 'Dana@Acme.example', first_name: 'Dana', last_name: 'Ruiz', why: 'loop in Dana, dana@acme.example' }
  test('HubSpot: a new contact on the deal, the email in lower case', () => {
    const p = build(output({}, [dana, { ...dana }]))
    assert.equal(p.changes.length, 1)
    assert.equal(p.changes[0].label, 'New contact')
    assert.deepEqual(p.changes[0].after, { email: 'dana@acme.example', firstName: 'Dana', lastName: 'Ruiz' })
  })
  test('a contact already in the CRM is skipped', () => {
    assert.deepEqual(build(output({}, [dana]), { knownEmails: ['DANA@acme.example'] }).changes, [])
  })
  test('no email: dropped', () => {
    const p = build(output({}, [{ ...dana, email: 'Dana' }]))
    assert.deepEqual(p.dropped, [{ label: 'New contact: Dana Ruiz', reason: 'no email address' }])
  })
  test('Salesforce: on the account, and a last name is needed', () => {
    const ok = build(output({}, [dana]), { crm: SALESFORCE })
    assert.equal(ok.changes[0].label, 'New contact on Acme Logistics')
    const noLast = build(output({}, [{ ...dana, last_name: ' ' }]), { crm: SALESFORCE })
    assert.deepEqual(noLast.dropped, [{ label: 'New contact: dana@acme.example', reason: 'Salesforce needs a last name' }])
    const noAccount = build(output({}, [dana]), { crm: SALESFORCE, deal: { ...DEAL, accountId: null } })
    assert.equal(noAccount.dropped[0].reason, 'the deal has no account in Salesforce')
  })
})

describe('normalizers', () => {
  test('amount', () => {
    assert.equal(normalize.amount('12,000.50'), 12000.5)
    assert.equal(normalize.amount('48000.00'), 48000)
    assert.equal(normalize.amount(''), null)
    assert.equal(normalize.amount('lots'), null)
    assert.equal(sameValue('amount', '12000.00', 12000), true)
  })
  test('close date: a UTC day, whatever the time zone', () => {
    assert.equal(normalize.closeDate('2027-01-31T23:30:00.000Z'), '2027-01-31')
    assert.equal(normalize.closeDate('2027-01-31T17:00:00-08:00'), '2027-02-01')
    assert.equal(normalize.closeDate(Date.UTC(2027, 0, 31)), '2027-01-31')
    assert.equal(normalize.closeDate('2027-02-30'), null)
    assert.equal(isRealDate('2028-02-29'), true)
    assert.equal(isRealDate('2027-02-29'), false)
  })
  test('text fields are trimmed; empty is null', () => {
    assert.equal(normalize.nextStep('  Call back '), 'Call back')
    assert.equal(normalize.stage('   '), null)
  })
})

describe('matching a meeting to a deal', () => {
  const deals = [
    { id: 'd1', name: 'Acme renewal', stage: 'closedwon', lastActivity: '2026-12-10', domains: ['acme.example'], contactIds: ['c1'] },
    { id: 'd2', name: 'Acme expansion', stage: 'qualifiedtobuy', lastActivity: '2026-11-01', domains: ['acme.example'], contactIds: ['c1'] },
    { id: 'd3', name: 'Acme pilot', stage: 'qualifiedtobuy', lastActivity: '2026-12-01', domains: ['acme.example'], contactIds: [] },
    { id: 'd4', name: 'Bolt', stage: 'qualifiedtobuy', lastActivity: '2026-12-01', domains: ['bolt.example'], contactIds: [] },
  ]
  const contacts = [{ id: 'c1', email: 'priya@acme.example', dealIds: [] }]
  const closedStages = new Set(['closedwon'])
  test('by a known contact: open deals before closed ones', () => {
    const m = matchMeeting({ external: [{ email: 'priya@acme.example' }] }, { deals, contacts, closedStages })
    assert.deepEqual(m, { dealId: 'd2', otherDealIds: ['d1'], matchedBy: 'contact' })
  })
  test('by the email domain: the latest activity first', () => {
    const m = matchMeeting({ external: [{ email: 'new@acme.example' }] }, { deals, contacts, closedStages })
    assert.deepEqual(m, { dealId: 'd3', otherDealIds: ['d2', 'd1'], matchedBy: 'domain' })
  })
  test('no match: no deal', () => {
    const m = matchMeeting({ external: [{ email: 'x@else.example' }] }, { deals, contacts, closedStages })
    assert.deepEqual(m, { dealId: null, otherDealIds: [], matchedBy: null })
    assert.equal(NO_DEAL, 'No deal found for this meeting.')
  })
})
