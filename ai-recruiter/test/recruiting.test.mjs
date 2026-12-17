// Ashby, Google Calendar and the slot finder, against the stand-in for Truto.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { createAshby, nextStage } from '../server/ats/ashby.mjs'
import { readBusy } from '../server/calendar.mjs'
import { mergeBusy, searchWindow, suggestSlots, validTimeZone } from '../server/slots.mjs'
import { createTrutoClient } from '../server/truto.mjs'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { NOW } from './seed.mjs'

const clientFor = (fake) => createTrutoClient({ token: VALID_TOKEN, apiUrl: fake.url, sleep: async () => {}, log: () => {} })

describe('Ashby through the Proxy API', () => {
  let fake
  let ashby
  before(async () => {
    fake = await startFakeTruto({ now: () => NOW })
    ashby = createAshby(clientFor(fake), 'acct-ashby')
  })
  after(() => fake.close())

  test('open jobs only, with the hiring team as interviewers', async () => {
    const jobs = await ashby.listJobs()
    assert.deepEqual(jobs.map((j) => j.id).sort(), ['job-backend', 'job-designer', 'job-sales'])
    const backend = jobs.find((j) => j.id === 'job-backend')
    assert.ok(backend.team.length >= 3)
    assert.ok(backend.team.every((m) => m.email && m.name && m.userId))
  })

  test('active applications of one job only', async () => {
    const { applications, more } = await ashby.listApplications('job-backend')
    assert.equal(applications.length, 24)
    assert.equal(more, false)
    assert.ok(applications.every((a) => a.status === 'Active' && a.jobId === 'job-backend'))
  })

  test('a long list stops at the limit and says there are more', async () => {
    const { applications, more } = await ashby.listApplications('job-backend', { max: 10 })
    assert.equal(applications.length, 10)
    assert.equal(more, true)
  })

  test('stages come from the application\'s own plan, not the job\'s default', async () => {
    const app = await ashby.getApplication('app-005')
    assert.equal(app.stage.planId, 'plan-eng-referral')
    const stages = await ashby.listStages(app.stage.planId)
    const next = nextStage(stages, app.stage)
    assert.ok(next.id.startsWith('plan-eng-referral-'))
    const moved = await ashby.changeStage('app-005', next.id, 'k-005')
    assert.equal(moved.currentInterviewStage.id, next.id)
  })

  test('Advance never picks an Archived stage, and stops after the last stage', () => {
    const stages = [
      { id: 's1', type: 'Active' },
      { id: 's2', type: 'Hired' },
      { id: 's3', type: 'Archived' },
    ]
    assert.equal(nextStage(stages, { id: 's1' }).id, 's2')
    assert.equal(nextStage(stages, { id: 's2' }), null)
    assert.equal(nextStage(stages, { id: 'nope' }), null)
  })

  test('a stage change sends the two ids only; a note is plain text with no notifications', async () => {
    await ashby.addNote('cand-002', 'Strong on Postgres.', 'k-note')
    const [change] = fake.state.calls.filter((c) => c.path === '/proxy/applications/change_stage')
    assert.deepEqual(Object.keys(change.body).sort(), ['applicationId', 'interviewStageId'])
    const note = fake.state.calls.find((c) => c.path === '/proxy/candidate_notes' && c.method === 'POST')
    assert.deepEqual(note.body, { candidateId: 'cand-002', note: { type: 'text/plain', value: 'Strong on Postgres.' }, sendNotifications: false })
  })

  test('Ashby\'s success:false answer becomes a refusal', async () => {
    await assert.rejects(ashby.getApplication('app-nope'), { name: 'AshbyRefusal' })
    await assert.rejects(ashby.changeStage('app-001', 'plan-design-s2', 'k-x'), { name: 'AshbyRefusal' })
  })

  test('notes come without HTML', async () => {
    const notes = await ashby.listNotes('cand-001')
    assert.ok(notes.length > 0)
    assert.ok(notes.every((n) => !/<[^>]+>/.test(n.text)))
  })
})

describe('busy times from Google Calendar', () => {
  const window = { from: NOW, to: NOW + 5 * 86_400_000 }
  const people = ['tom.berg@example.com', 'priya.shah@example.com', 'sam.okafor@example.com']

  test('free/busy first: a free/busy-only calendar reads; an unshared one is named', async () => {
    const fake = await startFakeTruto({ now: () => NOW })
    try {
      const out = await readBusy(clientFor(fake), 'acct-gcal', people, window)
      assert.equal(out.via, 'free_busy')
      assert.ok(out.busy['priya.shah@example.com'].length > 0)
      assert.deepEqual(out.unreadable, ['sam.okafor@example.com'])
      assert.equal(fake.state.calls.filter((c) => c.path === '/proxy/free_busy').length, 1)
    } finally {
      await fake.close()
    }
  })

  test('without free/busy: events per person; free/busy-only and unshared calendars are named', async () => {
    const fake = await startFakeTruto({ now: () => NOW, noFreeBusy: true })
    try {
      const logs = []
      const out = await readBusy(clientFor(fake), 'acct-gcal', people, { ...window, log: (l) => logs.push(l) })
      assert.equal(out.via, 'events')
      assert.ok(out.busy['tom.berg@example.com'].length > 0)
      assert.deepEqual(out.unreadable.sort(), ['priya.shah@example.com', 'sam.okafor@example.com'])
      assert.equal(logs.length, 1)
    } finally {
      await fake.close()
    }
  })

  test('both ways give the same busy times for a calendar shared in full', async () => {
    const a = await startFakeTruto({ now: () => NOW })
    const b = await startFakeTruto({ now: () => NOW, noFreeBusy: true })
    try {
      const viaFreeBusy = await readBusy(clientFor(a), 'acct-gcal', ['tom.berg@example.com'], window)
      const viaEvents = await readBusy(clientFor(b), 'acct-gcal', ['tom.berg@example.com'], window)
      assert.deepEqual(mergeBusy(viaFreeBusy.busy), mergeBusy(viaEvents.busy))
    } finally {
      await a.close()
      await b.close()
    }
  })

  test('a Truto error that is not "no such resource" is not hidden', async () => {
    const fake = await startFakeTruto({ now: () => NOW, faults: [{ path: '/proxy/free_busy', status: 500, remote: true }] })
    try {
      await assert.rejects(readBusy(clientFor(fake), 'acct-gcal', people, window), (e) => e.status === 500)
    } finally {
      await fake.close()
    }
  })
})

describe('interview slots', () => {
  const monday = Date.parse('2026-12-14T08:00:00.000Z')

  test('weekdays 9 to 5 in the recruiter\'s time zone, at most 2 a day and 8 in all', () => {
    const slots = suggestSlots({ busy: {}, now: monday, timeZone: 'Europe/London', minutes: 60 })
    assert.equal(slots.length, 8)
    const byDay = Object.groupBy(slots, (s) => s.start.slice(0, 10))
    assert.ok(Object.values(byDay).every((d) => d.length <= 2))
    for (const s of slots) {
      const hour = new Date(s.start).getUTCHours()
      assert.ok(hour >= 9 && hour + 1 <= 17, s.start)
      assert.ok(![0, 6].includes(new Date(s.start).getUTCDay()))
    }
  })

  test('never overlaps anyone\'s busy time', () => {
    const busy = { a: [{ start: '2026-12-14T09:00:00Z', end: '2026-12-14T12:00:00Z' }], b: [{ start: '2026-12-14T11:30:00Z', end: '2026-12-14T15:00:00Z' }] }
    const slots = suggestSlots({ busy, now: monday, timeZone: 'UTC', minutes: 45 })
    const first = slots[0]
    assert.equal(first.start, '2026-12-14T15:00:00.000Z')
    const blocked = mergeBusy(busy)
    for (const s of slots) assert.ok(!blocked.some(([bs, be]) => bs < Date.parse(s.end) && be > Date.parse(s.start)))
  })

  test('a fully booked week gives no slots', () => {
    const busy = { a: [{ start: '2026-12-14T00:00:00Z', end: '2026-12-26T00:00:00Z' }] }
    assert.deepEqual(suggestSlots({ busy, now: monday, timeZone: 'UTC', minutes: 30 }), [])
  })

  test('another time zone moves the working day', () => {
    const [first] = suggestSlots({ busy: {}, now: monday, timeZone: 'America/New_York', minutes: 30 })
    assert.equal(first.start, '2026-12-14T14:00:00.000Z') // 09:00 in New York
  })

  test('the busy window ends with the last working day; time zones are checked', () => {
    const { from, to } = searchWindow(monday, 'UTC')
    assert.equal(from, monday)
    assert.equal(new Date(to).toISOString(), '2026-12-18T17:00:00.000Z')
    assert.equal(validTimeZone('Europe/London'), true)
    assert.equal(validTimeZone('Mars/Base'), false)
    assert.equal(validTimeZone(''), false)
  })
})
