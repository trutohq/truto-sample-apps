// The stand-in refuses what Truto, Ashby and Google Calendar refuse: one test
// per refusal, so a test against the stand-in can't pass where the real API fails.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { NOW, seedAccounts, TENANT_ID } from './seed.mjs'

let fake
const call = async (method, path, { body, token = VALID_TOKEN, headers = {} } = {}) => {
  const response = await fetch(fake.url + path, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: response.status, body: await response.json().catch(() => null), headers: response.headers }
}
const on = (account) => (path) => `/proxy/${path}${path.includes('?') ? '&' : '?'}integrated_account_id=${account}`
const ashby = on('acct-ashby')
const gcal = on('acct-gcal')
const WEEK = 'timeMin=2026-12-14T00:00:00.000Z&timeMax=2026-12-19T00:00:00.000Z'

describe('the stand-in for Truto', () => {
  before(async () => {
    const accounts = seedAccounts({ now: NOW })
    accounts.push({ ...accounts[0], id: 'acct-paused', status: 'needs_reauth' })
    // An Ashby key that can read but not write, and one that can't read interview stages.
    accounts.push({ ...accounts[0], id: 'acct-readonly', data: { ...accounts[0].data, permissions: ['jobsRead', 'candidatesRead', 'interviewsRead'] } })
    accounts.push({ ...accounts[0], id: 'acct-nostages', data: { ...accounts[0].data, permissions: ['jobsRead', 'candidatesRead', 'candidatesWrite'] } })
    fake = await startFakeTruto({ accounts, now: () => NOW })
  })
  after(() => fake.close())

  describe('Truto', () => {
    test('401 without the Bearer token, and with a wrong one', async () => {
      assert.equal((await call('GET', '/integrated-account', { token: null })).status, 401)
      assert.equal((await call('GET', '/integrated-account', { token: 'wrong' })).status, 401)
    })

    test('link token: 400 without tenant_id', async () => {
      const r = await call('POST', '/link-token', { body: {} })
      assert.equal(r.status, 400)
      assert.match(r.body.message, /tenant_id is required/)
    })

    test('link token: 400 for tenant_id with integrated_account_id, 404 for an unknown account', async () => {
      assert.equal((await call('POST', '/link-token', { body: { integrated_account_id: 'acct-ashby', tenant_id: TENANT_ID } })).status, 400)
      assert.equal((await call('POST', '/link-token', { body: { integrated_account_id: 'acct-nope' } })).status, 404)
      assert.equal((await call('POST', '/link-token', { body: { tenant_id: TENANT_ID } })).status, 201)
    })

    test('the account list leaves out the data', async () => {
      const r = await call('GET', `/integrated-account?tenant_id=${TENANT_ID}`)
      assert.equal(r.status, 200)
      assert.ok(r.body.result.every((a) => !('data' in a)))
    })

    test('DELETE an unknown account: 404', async () => {
      assert.equal((await call('DELETE', '/integrated-account/acct-nope')).status, 404)
    })

    test('a Proxy call without integrated_account_id: 400', async () => {
      const r = await call('GET', '/proxy/jobs')
      assert.equal(r.status, 400)
      assert.match(r.body.message, /integrated_account_id is required/)
    })

    test('a Proxy call for an unknown account: 404', async () => {
      assert.equal((await call('GET', on('acct-nope')('jobs'))).status, 404)
    })

    test('a paused account: 401 integrated_account_needs_reauth', async () => {
      const r = await call('GET', on('acct-paused')('jobs'))
      assert.equal(r.status, 401)
      assert.equal(r.body.truto_error_code, 'integrated_account_needs_reauth')
    })

    test('a method the resource lacks: 400 (no job create, no application delete, no unknown resource)', async () => {
      assert.equal((await call('POST', ashby('jobs'), { body: { title: 'x' } })).status, 400)
      assert.equal((await call('DELETE', ashby('applications/app-001'))).status, 400)
      assert.equal((await call('POST', ashby('applications/archive'), { body: {} })).status, 400)
      assert.equal((await call('GET', ashby('offers'))).status, 400)
    })

    test('the same Idempotency-Key answers the first answer again, without a second write', async () => {
      const body = { candidateId: 'cand-001', note: { type: 'text/plain', value: 'once' }, sendNotifications: false }
      const headers = { 'Idempotency-Key': 'note-1' }
      const first = await call('POST', ashby('candidate_notes'), { body, headers })
      const again = await call('POST', ashby('candidate_notes'), { body, headers })
      assert.deepEqual(again.body, first.body)
      assert.equal(fake.account('acct-ashby').data.notes.filter((n) => n.content === 'once').length, 1)
    })

    test('lists page with next_cursor', async () => {
      const first = await call('GET', ashby('applications?limit=10'))
      assert.equal(first.body.result.length, 10)
      assert.ok(first.body.next_cursor)
      const second = await call('GET', ashby(`applications?limit=10&next_cursor=${first.body.next_cursor}`))
      assert.notEqual(second.body.result[0].id, first.body.result[0].id)
    })
  })

  describe('Ashby', () => {
    test('a key without a permission: 403 missing_endpoint_permission', async () => {
      const read = await call('GET', on('acct-nostages')('interview_stages?interviewPlanId=plan-eng'))
      assert.equal(read.status, 403)
      assert.equal(read.body.errorInfo.code, 'missing_endpoint_permission')
      const write = await call('POST', on('acct-readonly')('applications/change_stage'), { body: { applicationId: 'app-001', interviewStageId: 'plan-eng-s2' } })
      assert.equal(write.status, 403)
    })

    test('interview stages need interviewPlanId, and a known one', async () => {
      assert.equal((await call('GET', ashby('interview_stages'))).status, 400)
      assert.equal((await call('GET', ashby('interview_stages?interviewPlanId=plan-nope'))).status, 400)
      assert.equal((await call('GET', ashby('interview_stages?interviewPlanId=plan-eng'))).status, 200)
    })

    test('application list: an unknown status is refused', async () => {
      assert.equal((await call('GET', ashby('applications?status=Open'))).status, 400)
      const active = await call('GET', ashby('applications?status=Active&jobId=job-backend'))
      assert.ok(active.body.result.every((a) => a.status === 'Active' && a.job.id === 'job-backend'))
    })

    test('job list: an unknown status is refused', async () => {
      assert.equal((await call('GET', ashby('jobs?status=Live'))).status, 400)
    })

    test('reading an unknown application or candidate: success false', async () => {
      for (const path of ['applications/app-nope', 'candidates/cand-nope']) {
        const r = await call('GET', ashby(path))
        assert.equal(r.body.success, false)
      }
    })

    test('change stage: both ids required, no other fields', async () => {
      assert.equal((await call('POST', ashby('applications/change_stage'), { body: { applicationId: 'app-001' } })).body.success, false)
      const extra = await call('POST', ashby('applications/change_stage'), { body: { applicationId: 'app-001', interviewStageId: 'plan-eng-s2', sendEmail: true } })
      assert.equal(extra.body.success, false)
      assert.equal((await call('POST', ashby('applications/change_stage'), { body: { applicationId: 'app-nope', interviewStageId: 'plan-eng-s2' } })).body.success, false)
    })

    test('change stage: the stage must be in the application\'s own plan, not the job\'s default', async () => {
      // app-005 is on the referral plan; plan-eng is the job's default.
      const app = (await call('GET', ashby('applications/app-005'))).body.results
      assert.equal(app.currentInterviewStage.interviewPlanId, 'plan-eng-referral')
      const wrong = await call('POST', ashby('applications/change_stage'), { body: { applicationId: 'app-005', interviewStageId: 'plan-eng-s2' } })
      assert.equal(wrong.body.success, false)
    })

    test('change stage: an Archived stage needs an archive reason', async () => {
      const r = await call('POST', ashby('applications/change_stage'), { body: { applicationId: 'app-002', interviewStageId: 'plan-eng-s7' } })
      assert.equal(r.body.success, false)
      assert.match(r.body.errors[0], /archiveReasonId/)
    })

    test('notes: list needs a known candidateId', async () => {
      assert.equal((await call('GET', ashby('candidate_notes'))).status, 400)
      assert.equal((await call('GET', ashby('candidate_notes?candidateId=cand-nope'))).status, 400)
    })

    test('create note: a known candidate, a non-empty note of a known type, no other fields', async () => {
      const bad = [
        { candidateId: 'cand-nope', note: 'x' },
        { candidateId: 'cand-001', note: '' },
        { candidateId: 'cand-001', note: { type: 'text/markdown', value: 'x' } },
        { candidateId: 'cand-001', note: 'x', notifyCandidate: true },
        { note: 'x' },
      ]
      for (const body of bad) assert.equal((await call('POST', ashby('candidate_notes'), { body })).body.success, false, JSON.stringify(body))
    })
  })

  describe('Google Calendar', () => {
    test('free/busy needs timeMin, timeMax and items', async () => {
      assert.equal((await call('GET', gcal('free_busy?items[0][id]=tom.berg@example.com'))).status, 400)
      assert.equal((await call('GET', gcal(`free_busy?${WEEK}`))).status, 400)
    })

    test('free/busy: a calendar not shared answers an error for that calendar only', async () => {
      const r = await call('GET', gcal(`free_busy?${WEEK}&items[0][id]=sam.okafor@example.com&items[1][id]=priya.shah@example.com`))
      const cals = r.body.result[0].calendars
      assert.equal(cals['sam.okafor@example.com'].errors[0].reason, 'notFound')
      assert.ok(cals['priya.shah@example.com'].busy.length > 0)
    })

    test('free/busy leaves out cancelled, free and declined events', async () => {
      const r = await call('GET', gcal(`free_busy?${WEEK}&items[0][id]=tom.berg@example.com`))
      const busy = r.body.result[0].calendars['tom.berg@example.com'].busy
      const events = await call('GET', gcal(`events?calendar_id=tom.berg@example.com&${WEEK}`))
      assert.ok(busy.length < events.body.result.length)
    })

    test('events need calendar_id; a free/busy-only share answers 403, an unshared one 404', async () => {
      assert.equal((await call('GET', gcal(`events?${WEEK}`))).status, 400)
      assert.equal((await call('GET', gcal(`events?calendar_id=priya.shah@example.com&${WEEK}`))).status, 403)
      assert.equal((await call('GET', gcal(`events?calendar_id=sam.okafor@example.com&${WEEK}`))).status, 404)
    })

    test('without the free_busy resource: 400', async () => {
      const old = await startFakeTruto({ now: () => NOW, noFreeBusy: true })
      try {
        const r = await fetch(`${old.url}/proxy/free_busy?integrated_account_id=acct-gcal&${WEEK}&items[0][id]=tom.berg@example.com`, { headers: { Authorization: `Bearer ${VALID_TOKEN}` } })
        assert.equal(r.status, 400)
      } finally {
        await old.close()
      }
    })
  })
})
