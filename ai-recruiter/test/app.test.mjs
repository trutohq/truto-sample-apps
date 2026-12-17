// The app's server against the stand-in for Truto: what the pages call.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { chooseScorer, MAX_NOTE_LENGTH } from '../server/app.mjs'
import { createClaudeScorer } from '../server/scoring.mjs'
import { guardGlobalFetch, localOnlyFetch, OutsideCallRefused } from '../scripts/localOnly.mjs'
import { VALID_TOKEN } from './fake-truto.mjs'
import { callsTo, startApp, writesTo } from './helpers.mjs'

const oneSentence = (text) => typeof text === 'string' && text.length > 0 && !text.includes('\n') && !/Truto answered|\/proxy\//.test(text)
const TZ = 'Europe/London'

async function withApp(options, fn) {
  const t = await startApp(options)
  try {
    return await fn(t)
  } finally {
    await t.close()
  }
}

// Everything the pages read, and Score applicants, without a click on Advance or Add note.
async function browse(t) {
  await t.call('GET', '/api/accounts')
  const { json: jobs } = await t.call('GET', '/api/jobs')
  for (const job of jobs.jobs) {
    await t.call('POST', `/api/jobs/${job.id}/score`, {})
    const { json } = await t.call('GET', `/api/jobs/${job.id}`)
    const first = json.applicants[0]
    const { json: detail } = await t.call('GET', `/api/applications/${first.id}`)
    await t.call('POST', `/api/applications/${first.id}/slots`, { interviewers: detail.interviewers.map((i) => i.email), minutes: 30, timeZone: TZ })
  }
}

describe('reading, scoring and suggesting', () => {
  test('nothing is written to Ashby or the calendar without a click', async () => {
    await withApp({}, async (t) => {
      await browse(t)
      assert.deepEqual(writesTo(t.truto), [])
    })
  })

  test('applicants come ranked, best first, with the score breakdown on the applicant page', async () => {
    await withApp({}, async (t) => {
      await t.call('POST', '/api/jobs/job-backend/score', {})
      const { json } = await t.call('GET', '/api/jobs/job-backend')
      assert.equal(json.applicants.length, 24)
      const scores = json.applicants.map((a) => a.score.score)
      assert.deepEqual(scores, [...scores].sort((a, b) => b - a))
      const { json: detail } = await t.call('GET', `/api/applications/${json.applicants[0].id}`)
      assert.equal(detail.score.results.length, 4)
      assert.ok(detail.score.results.every((r) => r.reason))
    })
  })

  test('an applicant whose profile says nothing is Maybe, never Reject', async () => {
    await withApp({}, async (t) => {
      await t.call('POST', '/api/jobs/job-backend/score', {})
      const { json } = await t.call('GET', '/api/jobs/job-backend')
      // The fifth profile of each job is empty: app-005, app-013, app-021.
      const empty = json.applicants.filter((a) => ['app-005', 'app-013', 'app-021'].includes(a.id))
      assert.equal(empty.length, 3)
      for (const a of empty) {
        assert.equal(a.score.noEvidence, 4)
        assert.equal(a.score.recommendation, 'maybe')
      }
    })
  })

  test('scores are kept, and a second click scores nothing again', async () => {
    await withApp({}, async (t) => {
      const first = await t.call('POST', '/api/jobs/job-sales/score', {})
      assert.equal(first.json.scored, 18)
      const again = await t.call('POST', '/api/jobs/job-sales/score', {})
      assert.equal(again.json.scored, 0)
    })
  })

  test('new must-haves clear the shown scores until the next scoring', async () => {
    await withApp({}, async (t) => {
      await t.call('POST', '/api/jobs/job-sales/score', {})
      const saved = await t.call('PUT', '/api/jobs/job-sales/must-haves', { mustHaves: ['Salesforce', ' Salesforce ', 'Cold calling'] })
      assert.deepEqual(saved.json.mustHaves, ['Salesforce', 'Cold calling'])
      const { json } = await t.call('GET', '/api/jobs/job-sales')
      assert.ok(json.applicants.every((a) => a.score === null))
    })
  })

  test('must-haves: plain refusals for none, too many and too long', async () => {
    await withApp({}, async (t) => {
      for (const mustHaves of [[], ['  '], Array.from({ length: 11 }, (_, i) => `Skill ${i}`), ['x'.repeat(201)], 'Node.js']) {
        const r = await t.call('PUT', '/api/jobs/job-sales/must-haves', { mustHaves })
        assert.equal(r.status, 400, JSON.stringify(mustHaves))
        assert.ok(oneSentence(r.json.error))
      }
    })
  })

  test('scoring without must-haves asks for them first', async () => {
    await withApp({ mustHaves: false }, async (t) => {
      const r = await t.call('POST', '/api/jobs/job-backend/score', {})
      assert.equal(r.status, 409)
      assert.equal(r.json.code, 'no_must_haves')
    })
  })

  test('slots: free times of the chosen interviewers, and who could not be read', async () => {
    await withApp({}, async (t) => {
      const team = ['tom.berg@example.com', 'priya.shah@example.com', 'sam.okafor@example.com']
      const r = await t.call('POST', '/api/applications/app-001/slots', { interviewers: team, minutes: 60, timeZone: TZ })
      assert.equal(r.status, 200)
      assert.ok(r.json.slots.length > 0)
      assert.deepEqual(r.json.unreadable, ['sam.okafor@example.com'])
      assert.equal(r.json.via, 'free_busy')
    })
  })

  test('slots: plain refusals for a length, a time zone or an interviewer outside the team', async () => {
    await withApp({}, async (t) => {
      const base = { interviewers: ['tom.berg@example.com'], minutes: 30, timeZone: TZ }
      for (const body of [{ ...base, minutes: 20 }, { ...base, timeZone: 'Mars/Base' }, { ...base, interviewers: [] }, { ...base, interviewers: ['someone@else.com'] }]) {
        const r = await t.call('POST', '/api/applications/app-001/slots', body)
        assert.equal(r.status, 400, JSON.stringify(body))
        assert.ok(oneSentence(r.json.error))
      }
    })
  })

  test('the hiring team comes from Ashby\'s job, with names and emails', async () => {
    await withApp({}, async (t) => {
      const { json } = await t.call('GET', '/api/applications/app-001')
      assert.ok(json.interviewers.length >= 3)
      assert.ok(json.interviewers.every((i) => i.email && i.name))
    })
  })
})

describe('Advance and Add note: on a click only, and once', () => {
  test('Advance moves to the next stage of the application\'s own plan', async () => {
    await withApp({}, async (t) => {
      const { json } = await t.call('GET', '/api/applications/app-005')
      assert.equal(json.application.stage.planId, 'plan-eng-referral')
      const r = await t.call('POST', '/api/applications/app-005/advance', { stageId: json.nextStage.id })
      assert.equal(r.status, 200)
      const [write] = writesTo(t.truto)
      assert.deepEqual(write.body, { applicationId: 'app-005', interviewStageId: json.nextStage.id })
    })
  })

  test('a double click moves one stage, not two', async () => {
    await withApp({}, async (t) => {
      const { json } = await t.call('GET', '/api/applications/app-001')
      const body = { stageId: json.nextStage.id }
      const [a, b] = await Promise.all([t.call('POST', '/api/applications/app-001/advance', body), t.call('POST', '/api/applications/app-001/advance', body)])
      const later = await t.call('POST', '/api/applications/app-001/advance', body)
      assert.deepEqual([a.status, b.status, later.status], [200, 200, 200])
      assert.equal(later.json.already, true)
      assert.equal(callsTo(t.truto, /change_stage/).length, 1)
    })
  })

  test('a stage that is no longer next, or a closed application, is refused in plain words', async () => {
    await withApp({}, async (t) => {
      const skip = await t.call('POST', '/api/applications/app-001/advance', { stageId: 'plan-eng-s4' })
      assert.equal(skip.status, 409)
      assert.equal(skip.json.code, 'stage_changed')
      const closed = await t.call('POST', '/api/applications/app-901/advance', { stageId: 'plan-eng-s2' })
      assert.equal(closed.status, 409)
      assert.equal(closed.json.code, 'not_active')
      assert.equal(writesTo(t.truto).length, 0)
    })
  })

  test('Advance never archives (rejects) an applicant', async () => {
    await withApp({}, async (t) => {
      const r = await t.call('POST', '/api/applications/app-001/advance', { stageId: 'plan-eng-s7' })
      assert.equal(r.status, 409)
      assert.equal(writesTo(t.truto).length, 0)
    })
  })

  test('Add note: plain text, no notifications, once per press of Save', async () => {
    await withApp({}, async (t) => {
      const text = 'Strong Postgres answers in the screen.'
      const first = { text, clickId: 'press-1' }
      // The same press sent again (a retry) writes once.
      await Promise.all([t.call('POST', '/api/applications/app-002/notes', first), t.call('POST', '/api/applications/app-002/notes', first)])
      const again = await t.call('POST', '/api/applications/app-002/notes', first)
      assert.equal(again.status, 200)
      const notesOf = () => t.truto.account('acct-ashby').data.notes.filter((n) => n.content === text)
      assert.equal(notesOf().length, 1)
      assert.equal(notesOf()[0].sendNotifications, false)
      // A second press with the same text on the same day is a second note.
      const second = await t.call('POST', '/api/applications/app-002/notes', { text, clickId: 'press-2' })
      assert.equal(second.status, 200)
      assert.equal(notesOf().length, 2)
    })
  })

  test('Add note: an empty or too long note, or one with no press id, is refused before anything is sent', async () => {
    await withApp({}, async (t) => {
      for (const text of ['', '   ', 'x'.repeat(MAX_NOTE_LENGTH + 1), 42]) {
        const r = await t.call('POST', '/api/applications/app-002/notes', { text, clickId: 'c1' })
        assert.equal(r.status, 400)
      }
      for (const clickId of [undefined, '', 'x'.repeat(101), 'a b', 7]) {
        const r = await t.call('POST', '/api/applications/app-002/notes', { text: 'hello', clickId })
        assert.equal(r.status, 400)
      }
      assert.equal(writesTo(t.truto).length, 0)
    })
  })

  test('a write Ashby refuses says so in one sentence', async () => {
    const accounts = (await import('./seed.mjs')).seedAccounts()
    accounts[0].data.permissions = ['jobsRead', 'candidatesRead', 'interviewsRead']
    await withApp({ fake: { accounts } }, async (t) => {
      const r = await t.call('POST', '/api/applications/app-002/notes', { text: 'hello', clickId: 'c1' })
      assert.equal(r.status, 502)
      assert.equal(r.json.code, 'ats_permission')
      assert.ok(oneSentence(r.json.error.split('. ')[0]))
    })
  })

  test('changes are taken only from the app\'s own pages, on this computer', async () => {
    await withApp({}, async (t) => {
      const foreign = await t.call('POST', '/api/applications/app-002/notes', { text: 'x', clickId: 'c1' }, { origin: 'https://evil.example' })
      assert.equal(foreign.status, 403)
      const remote = await t.call('GET', '/api/jobs', undefined, { host: 'recruiter.example.com' })
      assert.equal(remote.status, 403)
    })
  })
})

describe('when something breaks, one plain sentence', () => {
  const cases = [
    ['nothing connected', { fake: { accounts: [] } }, '/api/jobs', 409, 'not_connected'],
    ['Truto refuses the token (401)', { token: 'wrong-token' }, '/api/jobs', 502, 'truto_token'],
    ['the plan limit (402)', { fake: { faults: [{ path: '/proxy/jobs', status: 402, body: { statusCode: 402, truto_error_code: 'unified_add_on_required' } }] } }, '/api/jobs', 502, 'plan_limit'],
    ['Ashby is busy (429, twice)', { fake: { faults: [{ path: '/proxy/jobs', status: 429, remote: true, times: 5 }] } }, '/api/jobs', 502, 'app_busy'],
    ['Ashby is down (500)', { fake: { faults: [{ path: '/proxy/jobs', status: 500, remote: true, times: 5 }] } }, '/api/jobs', 502, 'app_down'],
    ['Truto is down (500)', { fake: { faults: [{ path: '/proxy/jobs', status: 500, times: 5 }] } }, '/api/jobs', 502, 'truto_down'],
  ]
  for (const [name, options, path, status, code] of cases) {
    test(name, async () => {
      await withApp(options, async (t) => {
        const r = await t.call('GET', path)
        assert.equal(r.status, status)
        assert.equal(r.json.code, code)
        assert.ok(oneSentence(r.json.error), r.json.error)
      })
    })
  }

  test('a 429 once is waited out and tried again', async () => {
    await withApp({ fake: { rateLimitOnce: ['/proxy/jobs'] } }, async (t) => {
      assert.equal((await t.call('GET', '/api/jobs')).status, 200)
    })
  })

  test('an account that needs reconnecting', async () => {
    const accounts = (await import('./seed.mjs')).seedAccounts()
    accounts[0].status = 'needs_reauth'
    await withApp({ fake: { accounts } }, async (t) => {
      const r = await t.call('GET', '/api/jobs')
      assert.equal(r.json.code, 'needs_reconnect')
      const { json } = await t.call('GET', '/api/accounts')
      assert.equal(json.apps[0].account.status, 'reconnect')
    })
  })

  test('slots with no calendar connected', async () => {
    const accounts = (await import('./seed.mjs')).seedAccounts().slice(0, 1)
    await withApp({ fake: { accounts } }, async (t) => {
      const r = await t.call('POST', '/api/applications/app-001/slots', { interviewers: ['tom.berg@example.com'], minutes: 30, timeZone: TZ })
      assert.equal(r.status, 409)
      assert.equal(r.json.code, 'not_connected')
    })
  })

  test('an empty job: no applicants, and scoring has nothing to do', async () => {
    await withApp({}, async (t) => {
      t.truto.account('acct-ashby').data.jobs.push({ id: 'job-empty', title: 'Data Analyst', status: 'Open', defaultInterviewPlanId: 'plan-eng', hiringTeam: [] })
      await t.call('PUT', '/api/jobs/job-empty/must-haves', { mustHaves: ['SQL'] })
      const { json } = await t.call('GET', '/api/jobs/job-empty')
      assert.deepEqual(json.applicants, [])
      assert.equal((await t.call('POST', '/api/jobs/job-empty/score', {})).json.scored, 0)
    })
  })

  test('a huge job: the list stops at 2,000 and says there are more', async () => {
    await withApp({}, async (t) => {
      const data = t.truto.account('acct-ashby').data
      const template = data.applications.find((a) => a.id === 'app-001')
      for (let i = 0; i < 2100; i++) data.applications.push({ ...template, id: `app-bulk-${i}` })
      const { json } = await t.call('GET', '/api/jobs/job-backend')
      assert.equal(json.applicants.length, 2000)
      assert.equal(json.more, true)
    })
  })

  test('an unknown application: Ashby\'s refusal in one sentence', async () => {
    await withApp({}, async (t) => {
      const r = await t.call('GET', '/api/applications/app-nope')
      assert.equal(r.status, 502)
      assert.equal(r.json.code, 'ats_refused')
      assert.ok(oneSentence(r.json.error))
    })
  })
})

describe('when Claude fails', () => {
  const fakeAnthropic = (status, body) => async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const claude = (fetchImpl) => createClaudeScorer({ apiKey: 'sk-ant-test-key', fetchImpl, maxRetries: 0 })

  test('a wrong AI key stops scoring with one sentence', async () => {
    const scorer = claude(fakeAnthropic(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }))
    await withApp({ app: { scorer } }, async (t) => {
      const r = await t.call('POST', '/api/jobs/job-sales/score', {})
      assert.equal(r.status, 502)
      assert.equal(r.json.code, 'ai_key')
      assert.ok(oneSentence(r.json.error))
      assert.ok(!JSON.stringify(r.json).includes('sk-ant-test-key'))
    })
  })

  test('Claude declining one applicant skips that one and scores the rest', async () => {
    let n = 0
    const scorer = {
      kind: 'claude',
      label: 'Claude',
      async score(input) {
        n++
        if (n === 1) {
          const { AiError } = await import('../server/scoring.mjs')
          throw new AiError('Claude declined to score this applicant. Read the profile yourself.', 'ai_refused')
        }
        return { results: input.mustHaves.map((m) => ({ mustHave: m, result: 'met', reason: 'ok' })), by: 'Claude' }
      },
    }
    await withApp({ app: { scorer } }, async (t) => {
      const r = await t.call('POST', '/api/jobs/job-sales/score', {})
      assert.equal(r.status, 200)
      assert.equal(r.json.failed.length, 1)
      assert.equal(r.json.failed[0].code, 'ai_refused')
      assert.equal(r.json.scored, 17)
    })
  })
})

describe("a profile that uses the applicant's name", () => {
  test('is not scored: the applicant reads "Check by hand", after every scored applicant', async () => {
    const accounts = (await import('./seed.mjs')).seedAccounts()
    const data = accounts[0].data
    const candidate = data.candidates.find((c) => c.id === 'cand-002')
    const first = candidate.name.split(' ')[0]
    data.notes.push({ id: 'note-first-name', candidateId: 'cand-002', content: `<p>${first} knows PostgreSQL well.</p>`, createdAt: new Date().toISOString() })
    const seen = []
    const scorer = {
      kind: 'claude',
      label: 'Claude',
      async score(input) {
        seen.push(input)
        return { results: input.mustHaves.map((m) => ({ mustHave: m, result: 'met', reason: 'ok' })), by: 'Claude' }
      },
    }
    await withApp({ fake: { accounts }, app: { scorer } }, async (t) => {
      const { json: detail } = await t.call('GET', '/api/applications/app-002')
      const r = await t.call('POST', '/api/applications/app-002/score', {})
      assert.equal(r.status, 200)
      assert.equal(r.json.score.checkByHand, true)
      assert.equal(r.json.score.score, null)
      assert.ok(r.json.score.results.every((x) => x.result === 'no_evidence'))
      assert.equal(seen.length, 0)
      await t.call('POST', `/api/jobs/${detail.job.id}/score`, {})
      const { json } = await t.call('GET', `/api/jobs/${detail.job.id}`)
      const row = json.applicants.find((a) => a.id === 'app-002')
      assert.equal(row.score.checkByHand, true)
      const last = json.applicants.findLastIndex((a) => a.score && a.score.score !== null)
      assert.ok(json.applicants.indexOf(row) > last)
      assert.ok(seen.length > 0 && seen.every((i) => !JSON.stringify(i).includes(first)))
    })
  })
})

describe('secrets and candidate data stay out of logs and answers', () => {
  test('the logs never hold the token, the AI key, a name or an email', async () => {
    const accounts = (await import('./seed.mjs')).seedAccounts()
    const people = accounts[0].data.candidates.flatMap((c) => [c.name, c.primaryEmailAddress.value])
    // The key is set, so scoring goes to Claude; a fetch that stays on this computer makes it fail with ai_unreachable.
    await withApp({ fake: { accounts }, app: { anthropicFetch: localOnlyFetch(), config: { anthropicKey: 'sk-ant-secret' } } }, async (t) => {
      await browse(t)
      await t.call('POST', '/api/applications/app-002/notes', { text: 'Note for Jordan Hollis', clickId: 'c1' })
      await t.call('GET', '/api/applications/app-nope')
      const logs = t.logs.join('\n')
      for (const secret of [VALID_TOKEN, 'sk-ant-secret', ...people]) assert.ok(!logs.includes(secret), `the logs hold ${secret}`)
      const accountsAnswer = await t.call('GET', '/api/accounts')
      assert.ok(!accountsAnswer.text.includes(VALID_TOKEN))
    })
  })

  test('the saved file holds must-haves and results only, readable by this user only', async () => {
    await withApp({}, async (t) => {
      await t.call('POST', '/api/jobs/job-backend/score', {})
      const file = join(t.dir, 'recruiter.json')
      const text = readFileSync(file, 'utf8')
      assert.ok(!/@example\.com|Jordan|Hollis/.test(text))
      const { statSync } = await import('node:fs')
      assert.equal(statSync(file).mode & 0o777, 0o600)
    })
  })

  test('Disconnect deletes the account and forgets what the app kept for it', async () => {
    await withApp({}, async (t) => {
      await t.call('POST', '/api/jobs/job-backend/score', {})
      const r = await t.call('DELETE', '/api/accounts/acct-ashby')
      assert.equal(r.status, 200)
      const text = readFileSync(join(t.dir, 'recruiter.json'), 'utf8')
      assert.ok(!text.includes('acct-ashby'))
      assert.equal((await t.call('GET', '/api/jobs')).json.code, 'not_connected')
    })
  })
})

describe('the demo', () => {
  test('uses the sample scorer even when an AI key is set', () => {
    assert.equal(chooseScorer({ demo: true, anthropicKey: 'sk-ant-real' }).kind, 'sample')
    assert.equal(chooseScorer({ demo: false, anthropicKey: null }).kind, 'sample')
    assert.equal(chooseScorer({ demo: false, anthropicKey: 'sk-ant-real' }).kind, 'claude')
  })

  test('every fetch outside 127.0.0.1 is refused', async () => {
    const restore = guardGlobalFetch()
    try {
      for (const url of ['https://api.anthropic.com/v1/messages', 'https://api.truto.one/integrated-account', 'http://localhost:1/']) {
        await assert.rejects(fetch(url), OutsideCallRefused)
      }
    } finally {
      restore()
    }
    await assert.rejects(localOnlyFetch(async () => new Response('{}'))('https://example.com'), OutsideCallRefused)
  })

  test('a whole demo session sends nothing outside this computer, with a key set', async () => {
    const outside = []
    const guarded = localOnlyFetch((input, init) => fetch(input, init))
    const watching = (input, init) => guarded(input, init).catch((e) => {
      outside.push(String(input))
      throw e
    })
    await withApp({ app: { fetchImpl: watching, anthropicFetch: watching, config: { demo: true, anthropicKey: 'sk-ant-real' } } }, async (t) => {
      await browse(t)
      const { json } = await t.call('GET', '/api/accounts')
      assert.equal(json.demo, true)
      assert.equal(json.scorer, 'the sample scorer')
      assert.deepEqual(outside, [])
      assert.ok(t.truto.state.calls.length > 0)
    })
  })
})
