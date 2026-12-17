// The helpdesk's /api routes, through the stand-in for Truto and the canned assistant.
import assert from 'node:assert/strict'
import { afterEach, describe, test } from 'node:test'
import { DRIVE_SCOPES } from '../server/app.mjs'
import { HR_REASONS } from '../server/assistant.mjs'
import { SAY } from '../server/errors.mjs'
import { ASKER, callsTo, COLLEAGUE, NOW, startApp } from './helpers.mjs'

let running = []
afterEach(async () => {
  await Promise.all(running.map((r) => r.close()))
  running = []
})
async function start(options) {
  const r = await startApp(options)
  running.push(r)
  return r
}

describe('who can call the server', () => {
  test('only on this computer', async () => {
    const { call } = await start()
    const r = await call('GET', '/api/accounts', undefined, { host: 'helpdesk.example.com' })
    assert.equal(r.status, 403)
    assert.equal(r.json.code, 'not_local')
    assert.equal((await call('GET', '/api/accounts', undefined, { host: 'localhost:5173' })).status, 200)
  })

  test('a write from another web page is refused; the helpdesk\'s own pages pass', async () => {
    const { call, truto } = await start()
    const foreign = await call('POST', '/api/ask', { employeeId: ASKER, question: 'Can I take my dog to work?' }, { origin: 'https://evil.example' })
    assert.equal(foreign.status, 403)
    assert.equal(foreign.json.code, 'foreign_origin')
    assert.equal(callsTo(truto, /^\/proxy/).length, 0)
    const own = await call('POST', '/api/ask', { employeeId: ASKER, question: 'How many vacation days do I have left?' }, { origin: 'http://127.0.0.1:5173' })
    assert.equal(own.status, 200)
  })
})

describe('asking', () => {
  test('a time-off balance reads only the asker\'s own record', async () => {
    const { ask, truto } = await start()
    const r = await ask('How many vacation days do I have left?')
    assert.equal(r.status, 200)
    assert.match(r.json.answer, /^You have \d+ days? of vacation and \d+ days? of sick leave left\.$/)
    const balances = callsTo(truto, /^\/proxy\/time_off_balances/)
    assert.equal(balances.length, 1)
    assert.equal(balances[0].query.employee_id, ASKER)
    assert.equal(balances[0].query.end, new Date(NOW).toISOString().slice(0, 10))
  })

  test('a handbook answer comes with its source', async () => {
    const { ask } = await start()
    const r = await ask('How long is parental leave?')
    assert.equal(r.status, 200)
    assert.match(r.json.answer, /26 weeks/)
    assert.equal(r.json.source.title, 'Parental leave')
    assert.match(r.json.source.url, /^https:\/\/docs\.google\.com\/document\/d\//)
    assert.equal(r.json.sentToHr, false)
  })

  test('"My paycheck is short" goes to the inbox as "About pay"', async () => {
    const { ask, call } = await start()
    const r = await ask('My paycheck is short this month')
    assert.deepEqual(r.json, { answer: SAY.pay, source: null, sentToHr: true })
    const inbox = await call('GET', '/api/inbox')
    assert.equal(inbox.json.items.length, 1)
    assert.equal(inbox.json.items[0].reason, HR_REASONS.pay)
    assert.equal(inbox.json.items[0].employeeName, 'Priya Raman')
  })

  test('a taxi question is not a pay question', async () => {
    const { ask, call } = await start()
    const r = await ask('Can I expense a taxi to the airport?')
    assert.equal(r.status, 200)
    assert.equal(r.json.sentToHr, false)
    assert.equal(r.json.source.title, 'Expenses')
    assert.equal((await call('GET', '/api/inbox')).json.items.length, 0)
  })

  test('"paid" in a kind of leave, and "pay for", are policy questions, not pay', async () => {
    const { ask, call, truto } = await start()
    const parental = await ask('Is parental leave paid?')
    assert.equal(parental.json.sentToHr, false)
    assert.equal(parental.json.source.title, 'Parental leave')
    const balance = await ask('How many days of paid time off do I have left?')
    assert.match(balance.json.answer, /^You have \d+ days? of vacation/)
    assert.equal(callsTo(truto, /^\/proxy\/time_off_balances/).length, 1)
    const taxi = await ask('Does the company pay for a taxi to the airport?')
    assert.equal(taxi.json.sentToHr, false)
    assert.equal(taxi.json.source.title, 'Expenses')
    assert.equal((await call('GET', '/api/inbox')).json.items.length, 0)
  })

  test('a payday question that says the pay was short goes to HR as "About pay"', async () => {
    const { ask, call } = await start()
    const r = await ask('When is payday? My last one was short')
    assert.deepEqual(r.json, { answer: SAY.pay, source: null, sentToHr: true })
    assert.equal((await call('GET', '/api/inbox')).json.items[0].reason, HR_REASONS.pay)
  })

  test('"My sick leave paid only half" goes to HR as "About pay", not to the handbook', async () => {
    const { ask, call } = await start()
    const r = await ask('My sick leave paid only half')
    assert.deepEqual(r.json, { answer: SAY.pay, source: null, sentToHr: true })
    const inbox = await call('GET', '/api/inbox')
    assert.equal(inbox.json.items.length, 1)
    assert.equal(inbox.json.items[0].reason, HR_REASONS.pay)
  })

  test('"I wasn\'t paid for my holiday" goes to HR as "About pay", not to the handbook', async () => {
    const { ask, call } = await start()
    const r = await ask('I wasn\'t paid for my holiday')
    assert.deepEqual(r.json, { answer: SAY.pay, source: null, sentToHr: true })
    const inbox = await call('GET', '/api/inbox')
    assert.equal(inbox.json.items.length, 1)
    assert.equal(inbox.json.items[0].reason, HR_REASONS.pay)
  })

  test('"Will my vacation carry over?" cites the annual leave doc', async () => {
    const { ask } = await start()
    const r = await ask('Will my vacation carry over?')
    assert.equal(r.json.sentToHr, false)
    assert.equal(r.json.source.title, 'Annual leave')
    assert.match(r.json.answer, /carry up to 5 unused days/)
  })

  test('payday goes to the handbook, not to HR', async () => {
    const { ask } = await start()
    const r = await ask('When is payday?')
    assert.equal(r.json.sentToHr, false)
    assert.equal(r.json.source.title, 'Pay and payroll dates')
  })

  test('no policy: the question goes to HR', async () => {
    const { ask, call } = await start()
    const r = await ask('Can I bring my dog to the office?')
    assert.deepEqual(r.json, { answer: SAY.noPolicy, source: null, sentToHr: true })
    assert.equal((await call('GET', '/api/inbox')).json.items[0].reason, HR_REASONS.no_policy)
  })

  test('the inbox shows the newest first, without the summary or the employee id', async () => {
    let t = NOW
    const { ask, call } = await start({ app: { now: () => (t += 1000) } })
    await ask('My paycheck is short')
    await ask('I want to talk to a person about my contract')
    const { items } = (await call('GET', '/api/inbox')).json
    assert.deepEqual(items.map((i) => i.reason), [HR_REASONS.asked_for_hr, HR_REASONS.pay])
    assert.deepEqual(Object.keys(items[0]).sort(), ['at', 'employeeName', 'id', 'question', 'reason'])
  })

  test('an empty, long or broken question gets one sentence', async () => {
    const { ask, call } = await start()
    assert.equal((await ask('   ')).status, 400)
    assert.equal((await ask('x'.repeat(2001))).status, 400)
    assert.equal((await call('POST', '/api/ask', 'not json')).status, 400)
    const big = await call('POST', '/api/ask', { employeeId: ASKER, question: 'x'.repeat(30_000) })
    assert.equal(big.status, 413)
    assert.equal(big.json.error, 'The question is too long.')
  })

  test('someone no longer in BambooHR', async () => {
    const { ask } = await start()
    const r = await ask('How many vacation days do I have left?', '999')
    assert.equal(r.status, 404)
    assert.equal(r.json.error, SAY.unknownEmployee)
  })
})

describe('the name rule', () => {
  test('a colleague by full name or first name gets a clear no, and nothing is read for them', async () => {
    const { ask, truto } = await start()
    for (const q of [`How much leave does ${COLLEAGUE.name} have left?`, `How many sick days has ${COLLEAGUE.firstName} got?`]) {
      const r = await ask(q)
      assert.equal(r.json.answer, SAY.otherEmployee, q)
    }
    assert.equal(callsTo(truto, /^\/proxy\/time_off_balances/).length, 0)
    assert.equal(callsTo(truto, new RegExp(`^/proxy/employees/${COLLEAGUE.id}$`)).length, 0)
  })

  test('"leave in May" and the asker\'s own name pass', async () => {
    const { ask } = await start()
    assert.notEqual((await ask('Can I take annual leave in May?')).json.answer, SAY.otherEmployee)
    const own = await ask('This is Priya Raman: how many vacation days do I have left?')
    assert.match(own.json.answer, /^You have/)
  })

  test('when the staff list can\'t be read, the check is skipped and the question is still answered', async () => {
    const { ask } = await start({ fake: { faults: [{ path: '/proxy/employees', method: 'GET', status: 500, times: 10 }] } })
    const r = await ask(`How long is parental leave for ${COLLEAGUE.firstName}?`)
    assert.equal(r.status, 200)
    assert.match(r.json.answer, /26 weeks/)
  })
})

describe('connections', () => {
  test('the accounts list says which apps are connected', async () => {
    const { call } = await start()
    const r = await call('GET', '/api/accounts')
    assert.equal(r.headers.get('cache-control'), 'no-store')
    assert.deepEqual(
      r.json.apps.map((a) => [a.key, a.label, a.account?.status]),
      [
        ['hr', 'BambooHR', 'connected'],
        ['handbook', 'Google Drive', 'connected'],
      ],
    )
    assert.equal(JSON.stringify(r.json).includes('scopes'), false)
  })

  test('a paused account reads as needs reconnecting', async () => {
    const { call, truto } = await start()
    truto.state.accounts.find((a) => a.id === 'ia_bamboohr_1').status = 'needs_reauth'
    const r = await call('GET', '/api/accounts')
    assert.equal(r.json.apps[0].account.status, 'reconnect')
  })

  test('link tokens: read-only Drive scopes for Google Drive only, on new and reconnect', async () => {
    const { call, truto } = await start()
    for (const body of [
      { integration: 'googledrive' },
      { integration: 'googledrive', integrated_account_id: 'ia_googledrive_1' },
      { integration: 'bamboohr' },
      { integration: 'bamboohr', integrated_account_id: 'ia_bamboohr_1' },
    ]) {
      const r = await call('POST', '/api/link-token', body)
      assert.equal(r.status, 200, JSON.stringify(body))
      assert.equal(typeof r.json.link_token, 'string')
    }
    const [driveNew, driveAgain, hrNew, hrAgain] = truto.state.linkTokens
    assert.deepEqual(driveNew, { tenant_id: 'hr-team', scopes: DRIVE_SCOPES })
    assert.deepEqual(driveAgain, { integrated_account_id: 'ia_googledrive_1', scopes: DRIVE_SCOPES })
    assert.deepEqual(hrNew, { tenant_id: 'hr-team' })
    assert.deepEqual(hrAgain, { integrated_account_id: 'ia_bamboohr_1' })
  })

  test('a link token for another app or someone else\'s account is refused', async () => {
    const { call, truto } = await start()
    assert.equal((await call('POST', '/api/link-token', { integration: 'salesforce' })).status, 400)
    assert.equal((await call('POST', '/api/link-token', { integration: 'bamboohr', integrated_account_id: 'ia_googledrive_1' })).status, 404)
    assert.equal((await call('POST', '/api/link-token', { integration: 'bamboohr', integrated_account_id: 'ia_other_tenant' })).status, 404)
    assert.equal(truto.state.linkTokens.length, 0)
  })

  test('Truto refusing the link token: one sentence that names the app', async () => {
    const refusal = (code) => ({ path: '/link-token', method: 'POST', status: 400, body: { statusCode: 400, error: 'Bad Request', message: code, truto_error_code: code } })
    const { call } = await start({ fake: { faults: [refusal('app_credentials_not_configured'), refusal('truto_app_connection_limit')] } })
    const noApp = await call('POST', '/api/link-token', { integration: 'googledrive' })
    assert.equal(noApp.status, 502)
    assert.equal(noApp.json.error, 'Truto has no sign-in set up for Google Drive. Add the app\'s credentials in the Truto dashboard, then try again.')
    const limit = await call('POST', '/api/link-token', { integration: 'googledrive' })
    assert.equal(limit.json.code, 'connection_limit')
    assert.equal(JSON.stringify(limit.json).includes('trtlnk_'), false)
  })

  test('disconnect, then asking says to connect BambooHR', async () => {
    const { call, ask } = await start()
    assert.equal((await call('DELETE', '/api/accounts/ia_bamboohr_1')).status, 200)
    const r = await ask('How many vacation days do I have left?')
    assert.equal(r.status, 409)
    assert.equal(r.json.error, SAY.hrNotConnected)
    assert.equal((await call('DELETE', '/api/accounts/ia_unknown')).status, 404)
  })

  test('demo connect works only in the demo', async () => {
    const { call } = await start()
    assert.equal((await call('POST', '/api/demo/connect', { integration: 'bamboohr' })).status, 404)

    let fake
    const demo = await start({ app: { config: { demo: true, restoreDemoAccount: (i) => fake.restore(i) } } })
    fake = demo.truto
    await demo.call('DELETE', '/api/accounts/ia_bamboohr_1')
    assert.equal((await demo.call('GET', '/api/accounts')).json.apps[0].account, null)
    assert.equal((await demo.call('POST', '/api/demo/connect', { integration: 'bamboohr' })).status, 200)
    const after = await demo.call('GET', '/api/accounts')
    assert.equal(after.json.demo, true)
    assert.equal(after.json.apps[0].account.status, 'connected')
  })
})

test('read-only: a whole session sends no write through the Proxy API', async () => {
  const { ask, call, truto } = await start()
  await call('GET', '/api/accounts')
  await call('GET', '/api/employees')
  await ask('How many vacation days do I have left?')
  await ask('How long is parental leave?')
  await ask('My paycheck is short')
  await ask('Can I bring my dog to the office?')
  assert.deepEqual(truto.state.writes, [])
  assert.equal(truto.state.calls.filter((c) => c.path.startsWith('/proxy') && c.method !== 'GET').length, 0)
})

test('the staff list holds id, name and job title only, sorted by name', async () => {
  const { call } = await start()
  const { employees } = (await call('GET', '/api/employees')).json
  assert.equal(employees.length, 40)
  assert.deepEqual(Object.keys(employees[0]).sort(), ['id', 'jobTitle', 'name'])
  const names = employees.map((e) => e.name)
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)))
})
