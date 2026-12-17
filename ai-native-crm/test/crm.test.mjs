// The rules that join HubSpot, Gmail and Calendar, on small hand-made data.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { buildCrm, coldCheck, followUpsToday, stageIsOpen } from '../server/crm.mjs'

const NOW = Date.parse('2026-12-16T09:00:00.000Z')
const DAY = 86_400_000
const iso = (daysAgo) => new Date(NOW - daysAgo * DAY).toISOString()

const pipelines = [
  { id: 'default', label: 'Sales', stages: [{ id: 'open1', label: 'Talking', isClosed: false }, { id: 'won', label: 'Won', isClosed: true }] },
]

function data({ owner = 'maya@lumenlabs.io', messages = [], events = [], contacts = [], companies = [], deals = [], windowDays = 30 } = {}) {
  let n = 0
  const byId = {}
  for (const m of messages) {
    const id = `m${++n}`
    byId[id] = { id, threadId: id, subject: m.subject || 'Hello', at: iso(m.daysAgo), from: m.from, to: m.to, ...(m.sent ? { sent: true } : {}) }
  }
  return {
    hubspot: { accountId: 'h', contacts, companies, deals, pipelines, capped: [] },
    gmail: { accountId: 'g', owner, messages: byId, windowStart: iso(windowDays), newCount: 0, capped: [] },
    calendar: {
      accountId: 'c',
      owner: null,
      events: events.map((e, i) => ({ id: `e${i}`, title: e.title || 'Call', start: iso(e.daysAgo), end: iso(e.daysAgo), cancelled: false, attendees: e.attendees })),
      capped: [],
    },
    now: NOW,
  }
}
const me = (email = 'maya@lumenlabs.io') => ({ name: 'Maya', email })
const them = (email, name = '') => ({ name, email })
const sent = (to, daysAgo, owner) => ({ from: me(owner), to: [them(to)], daysAgo })
const received = (from, daysAgo, owner) => ({ from: them(from), to: [me(owner)], daysAgo })

describe('suggested contacts', () => {
  test('people the founder wrote to or met, not in HubSpot, are suggested, with why', () => {
    const crm = buildCrm(
      data({
        messages: [sent('lena@quill.com', 3), received('lena@quill.com', 2)],
        events: [{ daysAgo: 1, attendees: [{ email: 'maya@lumenlabs.io', self: true }, { email: 'aisha@orbital.dev', name: 'Aisha Bello' }] }],
      })
    )
    assert.deepEqual(
      crm.suggested.map((p) => [p.email, p.why]),
      [
        ['aisha@orbital.dev', '1 meeting in the last 30 days'],
        ['lena@quill.com', '2 emails in the last 30 days'],
      ]
    )
    assert.equal(crm.suggested[0].name, 'Aisha Bello')
  })

  test('mail sent from a "send as" alias counts as sent, and the alias as the founder\'s', () => {
    const alias = { name: 'Maya', email: 'maya@lumen.dev' }
    const crm = buildCrm(
      data({
        messages: [
          { from: alias, to: [them('pat@prospect.com')], daysAgo: 3, sent: true },
          // A reply to the alias: the alias is the founder, not someone to suggest.
          { from: them('pat@prospect.com'), to: [alias], daysAgo: 2 },
        ],
      })
    )
    assert.deepEqual(crm.suggested.map((p) => [p.email, p.why]), [['pat@prospect.com', '2 emails in the last 30 days']])
    const pat = crm.people.find((p) => p.email === 'pat@prospect.com')
    assert.deepEqual(pat.emails.map((e) => e.direction).sort(), ['received', 'sent'])
  })

  test('not suggested: in HubSpot, a machine, a colleague, or someone who only wrote in', () => {
    const crm = buildCrm(
      data({
        contacts: [{ id: '1', name: 'Ana', email: 'ana@acme.com', companyIds: [] }],
        messages: [
          sent('ana@acme.com', 1),
          sent('noreply@service.com', 1),
          sent('ravi@lumenlabs.io', 1),
          received('pitch@leadsfast.biz', 1),
        ],
      })
    )
    assert.deepEqual(crm.suggested, [])
  })

  test('a founder on gmail.com: a gmail.com prospect is still suggested', () => {
    const owner = 'maya.founder@gmail.com'
    const crm = buildCrm(data({ owner, messages: [sent('tom.becker@gmail.com', 2, owner)] }))
    assert.deepEqual(crm.suggested.map((p) => p.email), ['tom.becker@gmail.com'])
  })

  test('a gmail.com address is never matched to a company by its domain', () => {
    const crm = buildCrm(
      data({
        companies: [{ id: 'c1', name: 'Gmail Inc', domain: 'gmail.com' }],
        deals: [{ id: 'd1', name: 'D', stage: 'open1', pipeline: 'default', contactIds: [], companyIds: ['c1'] }],
        messages: [sent('tom@gmail.com', 2)],
      })
    )
    assert.equal(crm.suggested[0].company, null)
    assert.equal(crm.deals[0].lastTouch, null)
  })
})

describe('deals going cold', () => {
  const company = { id: 'c1', name: 'Acme', domain: 'acme.com' }
  const deal = (stage = 'open1') => ({ id: 'd1', name: 'Acme deal', stage, pipeline: 'default', amount: 10, contactIds: [], companyIds: ['c1'] })

  test('an open deal with no touch in 14 days is going cold; 13 days is not', () => {
    const cold = buildCrm(data({ companies: [company], deals: [deal()], messages: [received('bob@acme.com', 14)] }))
    assert.equal(cold.deals[0].daysQuiet, 14)
    assert.equal(cold.deals[0].goingCold, true)
    const warm = buildCrm(data({ companies: [company], deals: [deal()], messages: [received('bob@acme.com', 13)] }))
    assert.equal(warm.deals[0].goingCold, false)
  })

  test('a meeting counts as a touch, and the next meeting shows', () => {
    const crm = buildCrm(
      data({
        companies: [company],
        deals: [deal()],
        events: [
          { daysAgo: 5, attendees: [{ email: 'bob@acme.com' }] },
          { daysAgo: -2, title: 'Pricing', attendees: [{ email: 'bob@acme.com' }] },
        ],
      })
    )
    assert.equal(crm.deals[0].daysQuiet, 5)
    assert.equal(crm.deals[0].nextMeeting.title, 'Pricing')
    assert.equal(crm.deals[0].goingCold, false)
  })

  test('a closed deal is never going cold', () => {
    const crm = buildCrm(data({ companies: [company], deals: [deal('won')] }))
    assert.equal(crm.deals[0].open, false)
    assert.equal(crm.deals[0].goingCold, false)
  })

  test('without Gmail or Calendar, or with a short email read, no deal is marked cold, and the reason says why', () => {
    const base = data({ companies: [company], deals: [deal()] })
    const noGmail = buildCrm({ ...base, gmail: null })
    assert.equal(noGmail.goingCold.length, 0)
    assert.match(noGmail.coldCheck.reason, /Connect Gmail and Google Calendar/)
    const short = buildCrm(data({ companies: [company], deals: [deal()], windowDays: 6 }))
    assert.equal(short.goingCold.length, 0)
    assert.match(short.coldCheck.reason, /less than 14 days/)
    assert.equal(coldCheck({ gmail: { windowStart: iso(14) }, calendar: {}, now: NOW }).ok, true)
    const pastCapped = coldCheck({ gmail: { windowStart: iso(14) }, calendar: { pastCapped: true }, now: NOW })
    assert.equal(pastCapped.ok, false)
    assert.match(pastCapped.reason, /too many past meetings/)
  })

  test('without the pipelines, only HubSpot\'s default stages are known as open or closed', () => {
    assert.equal(stageIsOpen({ stage: 'contractsent' }, null), true)
    assert.equal(stageIsOpen({ stage: 'closedwon' }, null), false)
    assert.equal(stageIsOpen({ stage: '7744122' }, null), null)
    assert.equal(stageIsOpen({ stage: 'won', pipeline: 'default' }, pipelines), false)
  })
})

describe('follow-ups for today', () => {
  test('meetings today first, then people waiting for a reply, then deals going cold', () => {
    const crm = buildCrm(
      data({
        companies: [{ id: 'c1', name: 'Acme', domain: 'acme.com' }],
        contacts: [
          { id: '1', name: 'Bob Stone', email: 'bob@acme.com', companyIds: ['c1'] },
          { id: '2', name: 'Rosa Costa', email: 'rosa@kite.com', companyIds: [] },
        ],
        deals: [{ id: 'd1', name: 'Acme deal', stage: 'open1', pipeline: 'default', contactIds: ['1'], companyIds: ['c1'] }],
        // A stranger who only wrote in is not a follow-up: much of that is cold outreach.
        messages: [received('bob@acme.com', 20), received('rosa@kite.com', 2), received('pitch@leadsfast.biz', 1)],
        events: [{ daysAgo: -0.2, title: 'Coffee', attendees: [{ email: 'lena@quill.com', name: 'Lena' }] }],
      })
    )
    assert.deepEqual(
      followUpsToday(crm, NOW).map((f) => [f.name, f.reason]),
      [
        ['Lena', 'meeting_today'],
        ['Rosa Costa', 'waiting_for_reply'],
        ['Bob Stone', 'deal_going_cold'],
      ]
    )
  })
})
