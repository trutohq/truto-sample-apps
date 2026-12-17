// The app's server against the stand-in for Truto, with the sample data.
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { VALID_TOKEN } from './fake-truto.mjs'
import { callsTo, startApp } from './helpers.mjs'
import { seedAccounts } from './seed.mjs'

const with_ = async (options, fn) => {
  const t = await startApp(options)
  try {
    await fn(t)
  } finally {
    await t.close()
  }
}

describe('reading the sample data', () => {
  test('Today: next meetings, deals going cold, and the six people to add', () =>
    with_({}, async ({ call }) => {
      const { status, json } = await call('GET', '/api/today')
      assert.equal(status, 200)
      assert.deepEqual(json.problems, [])
      assert.equal(json.coldCheck.ok, true)
      assert.deepEqual(
        json.goingCold.map((d) => [d.name, d.daysQuiet]),
        // Kite has no email or meeting in 30 days: the most pressing. Northwind's
        // last email came 14 days and 18 hours ago, the edge of going cold.
        [
          ['Kite Payments: partnership', null],
          ['Granite Legal: renewal', 24],
          ['Brightpath Health: pilot', 20],
          ['Willow Software: team plan', 18],
          ['Delta Studio: design seats', 16],
          ['Northwind Dental: 3 clinics', 14],
        ]
      )
      assert.deepEqual(json.suggested.map((p) => p.email).sort(), [
        'aisha@orbitalai.dev',
        'hana.sato@outlook.com',
        'lena@quillhq.com',
        'marco@vitale.studio',
        'peter@riverstonebank.com',
        'tom.becker@gmail.com',
      ])
      assert.equal(json.suggested.find((p) => p.email === 'peter@riverstonebank.com').company, 'Riverstone Bank')
      assert.ok(json.meetings.length >= 5)
      assert.ok(json.meetings.every((m) => m.with.every((w) => w.email !== 'maya@lumenlabs.io')))
    }))

  test('Deals: last touch, next meeting, closed deals never cold, stages only from the deal\'s pipeline', () =>
    with_({}, async ({ call }) => {
      const { json } = await call('GET', '/api/deals')
      assert.equal(json.deals.length, 15)
      const deal = (name) => json.deals.find((d) => d.name.startsWith(name))
      assert.equal(deal('Cobalt').daysQuiet, 5)
      assert.equal(deal('Cobalt').goingCold, false)
      assert.equal(deal('Acme').nextMeeting.title, 'Acme Robotics / Lumen Labs')
      assert.equal(deal('Evergreen').open, false)
      assert.equal(deal('Evergreen').goingCold, false)
      assert.equal(deal('Kite').stageLabel, 'Pilot')
      assert.deepEqual(deal('Kite').stages.map((s) => s.label), ['Intro', 'Pilot', 'Signed'])
    }))

  test('People: HubSpot contacts with their emails and meetings, plus the suggestions', () =>
    with_({}, async ({ call }) => {
      const { json } = await call('GET', '/api/people')
      assert.equal(json.people.length, 66)
      const ana = json.people.find((p) => p.email === 'ana.ruiz@acmerobotics.com')
      assert.equal(ana.inHubSpot, true)
      assert.equal(ana.company, 'Acme Robotics')
      assert.equal(ana.emails.length, 2)
      assert.ok(ana.nextMeeting)
    }))
})

describe('break it', () => {
  test('empty accounts: each app says to connect it', () =>
    with_({ fake: { accounts: [] } }, async ({ call }) => {
      const { status, json } = await call('GET', '/api/today')
      assert.equal(status, 200)
      assert.deepEqual(json.problems.map((p) => p.code), ['not_connected', 'not_connected', 'not_connected'])
      assert.deepEqual(json.connected, { hubspot: false, gmail: false, calendar: false })
      assert.match(json.coldCheck.reason, /Connect Gmail and Google Calendar/)
    }))

  test('an app that needs reconnecting: the others still load', () => {
    const accounts = seedAccounts({ now: Date.parse('2026-12-16T09:00:00.000Z') })
    accounts[1].status = 'needs_reauth'
    return with_({ fake: { accounts } }, async ({ call, truto }) => {
      const { json } = await call('GET', '/api/today')
      assert.deepEqual(json.problems.map((p) => [p.app, p.code]), [['gmail', 'needs_reconnect']])
      assert.equal(json.connected.hubspot, true)
      assert.equal(callsTo(truto, /\/proxy\/messages/).length, 0)
      const accountsAnswer = await call('GET', '/api/accounts')
      assert.equal(accountsAnswer.json.apps.find((a) => a.key === 'gmail').account.status, 'reconnect')
    })
  })

  test('401: Truto refuses the API token, and the page gets a plain sentence', () =>
    with_({ token: 'wrong-token' }, async ({ call }) => {
      const { status, json } = await call('GET', '/api/today')
      assert.equal(status, 502)
      assert.equal(json.code, 'truto_token')
      assert.match(json.error, /TRUTO_API_TOKEN/)
    }))

  test('402 on HubSpot: a sentence for HubSpot, Gmail and Calendar still shown', () =>
    with_({ fake: { faults: [{ path: '/proxy/contacts', status: 402, body: { statusCode: 402, message: 'Payment required', truto_error_code: 'truto_app_balance_empty' } }] } }, async ({ call }) => {
      const { json } = await call('GET', '/api/today')
      assert.deepEqual(json.problems.map((p) => [p.app, p.code]), [['hubspot', 'plan_limit']])
      assert.equal(json.connected.gmail, true)
      assert.ok(json.meetings.length > 0)
    }))

  test('429: the Google free calls used up is a plan limit, not retried', () =>
    with_({ fake: { googleCallLimit: 0 } }, async ({ call, truto }) => {
      const { json } = await call('GET', '/api/today')
      assert.deepEqual(json.problems.map((p) => [p.app, p.code]), [['gmail', 'plan_limit'], ['calendar', 'plan_limit']])
      assert.equal(callsTo(truto, /oauth_user_info/).length, 1)
    }))

  test('429: an app\'s rate limit is waited out and read again', () =>
    with_({ fake: { rateLimitOnce: ['/proxy/deals'] } }, async ({ call }) => {
      const { json } = await call('GET', '/api/deals')
      assert.deepEqual(json.problems, [])
      assert.equal(json.deals.length, 15)
    }))

  test('500 from Gmail: Gmail is down, and the rest loads', () =>
    with_({ fake: { faults: [{ path: '/proxy/messages', status: 500, remote: true, times: Infinity }] } }, async ({ call }) => {
      const { json } = await call('GET', '/api/today')
      assert.deepEqual(json.problems.map((p) => [p.app, p.code]), [['gmail', 'app_down']])
      assert.match(json.problems[0].error, /Gmail isn't answering/)
      assert.equal(json.coldCheck.ok, false)
    }))

  test('a slow answer: the call stops at the time limit with a sentence', () =>
    with_({ fake: { faults: [{ path: '/proxy/events', hang: true, times: Infinity }] }, app: { callTimeoutMs: 50 } }, async ({ call }) => {
      const { json } = await call('GET', '/api/today')
      assert.deepEqual(json.problems.map((p) => [p.app, p.code]), [['calendar', 'slow']])
      assert.match(json.problems[0].error, /took too long/)
    }))

  test('a huge HubSpot: reads stop at 2,000 contacts and say so', () => {
    const accounts = seedAccounts({ now: Date.parse('2026-12-16T09:00:00.000Z') })
    const contacts = accounts[0].data.contacts
    for (let i = 0; i < 2100; i++) contacts.push({ id: String(100000 + i), properties: { email: `bulk${i}@example.org`, firstname: 'Bulk', lastname: String(i) } })
    return with_({ fake: { accounts } }, async ({ call, truto }) => {
      const { json } = await call('GET', '/api/people')
      assert.deepEqual(json.capped, ['HubSpot contacts'])
      assert.equal(json.people.filter((p) => p.inHubSpot).length, 2000)
      assert.ok(callsTo(truto, /\/proxy\/contacts$/).every((c) => Number(c.query.limit) <= 100))
    })
  })
})

describe('Calendar reads', () => {
  test('a capped past still shows the next 7 days, marks no deal as cold, and says so', () =>
    // The sample has 3 past meetings and 7 in the next 7 days; each read stops at 2.
    with_({ app: { maxEvents: 2 } }, async ({ call }) => {
      const { json } = await call('GET', '/api/today')
      assert.equal(json.meetings.length, 2, 'the next 7 days are read on their own')
      assert.equal(json.coldCheck.ok, false)
      assert.match(json.coldCheck.reason, /too many past meetings/)
      assert.equal(json.goingCold.length, 0)
      assert.ok(json.capped.includes('Calendar: past meetings'))
    }))
})

describe('Gmail reads', () => {
  test('a capped list with no reach back 14 days marks no deal as cold, and says so', () =>
    with_({ fake: { seed: { noise: 100 } }, app: { maxMessages: 100 } }, async ({ call }) => {
      const { json } = await call('GET', '/api/deals')
      assert.equal(json.coldCheck.ok, false)
      assert.match(json.coldCheck.reason, /^Emails read back to .* only, which is less than 14 days/)
      assert.equal(json.deals.find((d) => d.name.startsWith('Cobalt')).goingCold, false)
      assert.equal(json.deals.filter((d) => d.goingCold).length, 0)
    }))

  test('a second Refresh reads only new messages; the log counts the calls by app', () =>
    with_({}, async ({ call, truto, logs }) => {
      await call('POST', '/api/refresh')
      const first = callsTo(truto, /\/proxy\/messages/).length
      // The list, then one read per message.
      assert.ok(first > 30)
      assert.match(logs.at(-1), new RegExp(`Gmail ${first + 1}\\b.*New Gmail messages read: ${first - 1}\\.$`))
      truto.state.calls.length = 0
      await call('POST', '/api/refresh')
      const gmailCalls = callsTo(truto, /\/proxy\/(messages|oauth_user_info)/)
      assert.deepEqual(gmailCalls.map((c) => c.path), ['/proxy/messages'], 'only the list, no message read again')
      assert.match(logs.at(-1), /^Refresh: Truto calls by app: .*Gmail 1\b.* New Gmail messages read: 0\.$/)
    }))

  test('the stored messages stay on this computer only (file mode 600)', () =>
    with_({}, async ({ call, dir }) => {
      await call('POST', '/api/refresh')
      assert.equal(statSync(join(dir, 'crm.json')).mode & 0o777, 0o600)
    }))
})

describe('writes, only on a click', () => {
  test('Add to HubSpot: creates the contact once, and it leaves the suggestions', () =>
    with_({}, async ({ call, truto }) => {
      await call('GET', '/api/today')
      const r = await call('POST', '/api/contacts', { email: 'Lena@QuillHQ.com' })
      assert.equal(r.status, 200)
      assert.equal(r.json.contact.name, 'Lena Fischer')
      const posted = callsTo(truto, /^\/proxy\/contacts$/).filter((c) => c.method === 'POST')
      assert.equal(posted.length, 1)
      assert.deepEqual(posted[0].body.properties, { email: 'lena@quillhq.com', firstname: 'Lena', lastname: 'Fischer' })
      const today = await call('GET', '/api/today')
      assert.equal(today.json.suggested.some((p) => p.email === 'lena@quillhq.com'), false)
      const again = await call('POST', '/api/contacts', { email: 'lena@quillhq.com' })
      assert.equal(again.json.already, true)
    }))

  test('Add to HubSpot: only a suggested person, never a stranger\'s address', () =>
    with_({}, async ({ call }) => {
      const r = await call('POST', '/api/contacts', { email: 'pitch@leadsfast.biz' })
      assert.equal(r.status, 404)
      assert.equal((await call('POST', '/api/contacts', { email: 'not-an-email' })).status, 400)
    }))

  test('Add to HubSpot: a 409 (added elsewhere meanwhile) reads the contacts again', () =>
    with_({}, async ({ call, truto }) => {
      await call('GET', '/api/today')
      truto.state.accounts[0].data.contacts.push({ id: '777', properties: { email: 'marco@vitale.studio', firstname: 'Marco', lastname: 'Vitale' } })
      const r = await call('POST', '/api/contacts', { email: 'marco@vitale.studio' })
      assert.equal(r.status, 200)
      assert.equal(r.json.already, true)
      assert.equal(r.json.contact.id, '777')
    }))

  test('Add note: a double click writes one note', () =>
    with_({ fake: { delayMs: 20 } }, async ({ call, truto }) => {
      await call('GET', '/api/deals')
      const body = { target: 'deal', id: '5001', text: 'Sent the contract' }
      const [a, b] = await Promise.all([call('POST', '/api/notes', body), call('POST', '/api/notes', body)])
      assert.equal(a.status, 200)
      assert.deepEqual(a.json, b.json)
      const third = await call('POST', '/api/notes', body)
      assert.deepEqual(third.json, a.json)
      assert.equal(truto.state.accounts[0].data.notes.length, 1)
      const note = truto.state.accounts[0].data.notes[0]
      assert.deepEqual(note.associations, [{ to: { id: '5001' }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 214 }] }])
    }))

  test('Add note: after a failure, the next try sends a new key and saves the note', () =>
    with_({ fake: { faults: [{ path: '/proxy/notes', method: 'POST', status: 500, remote: true }] } }, async ({ call, truto }) => {
      await call('GET', '/api/people')
      const body = { target: 'contact', id: '201', text: 'Call back Monday' }
      const failed = await call('POST', '/api/notes', body)
      assert.equal(failed.status, 502)
      assert.match(failed.json.error, /^Couldn't save to HubSpot\./)
      const ok = await call('POST', '/api/notes', body)
      assert.equal(ok.status, 200)
      const keys = callsTo(truto, /\/proxy\/notes/).map((c) => c.headers['idempotency-key'])
      assert.equal(new Set(keys).size, 2)
    }))

  test('Add note: refused without text, too long, or for an unknown record', () =>
    with_({}, async ({ call }) => {
      assert.equal((await call('POST', '/api/notes', { target: 'deal', id: '5001', text: '  ' })).status, 400)
      assert.equal((await call('POST', '/api/notes', { target: 'deal', id: '5001', text: 'x'.repeat(5001) })).status, 400)
      assert.equal((await call('POST', '/api/notes', { target: 'company', id: '1', text: 'x' })).status, 400)
      assert.equal((await call('POST', '/api/notes', { target: 'deal', id: '999', text: 'x' })).status, 404)
    }))

  test('Change stage: the new stage shows on Deals', () =>
    with_({}, async ({ call }) => {
      await call('GET', '/api/deals')
      const r = await call('PATCH', '/api/deals/5001/stage', { stage: 'closedwon' })
      assert.equal(r.status, 200)
      assert.equal(r.json.deal.stageLabel, 'Closed Won')
      const deals = await call('GET', '/api/deals')
      const acme = deals.json.deals.find((d) => d.id === '5001')
      assert.equal(acme.stage, 'closedwon')
      assert.equal(acme.open, false)
    }))

  test('Change stage: a stage from another pipeline is refused before HubSpot is called', () =>
    with_({}, async ({ call, truto }) => {
      await call('GET', '/api/deals')
      const r = await call('PATCH', '/api/deals/5001/stage', { stage: '7744122' })
      assert.equal(r.status, 400)
      assert.equal(r.json.code, 'bad_stage')
      assert.equal(truto.state.calls.filter((c) => c.method === 'PATCH').length, 0)
    }))

  test('Change stage: refused when the stages could not be read', () =>
    with_({ fake: { faults: [{ path: '/proxy/pipelines', status: 500, times: Infinity }] } }, async ({ call }) => {
      const deals = await call('GET', '/api/deals')
      assert.equal(deals.json.pipelinesRead, false)
      assert.equal(deals.json.deals.find((d) => d.id === '5001').stages, null)
      const r = await call('PATCH', '/api/deals/5001/stage', { stage: 'closedwon' })
      assert.equal(r.status, 409)
      assert.equal(r.json.code, 'no_pipelines')
    }))

  test('Change stage without the write scope: a plain sentence', () => {
    const accounts = seedAccounts({ now: Date.parse('2026-12-16T09:00:00.000Z') })
    accounts[0].scopes = ['crm.objects.contacts.read']
    return with_({ fake: { accounts } }, async ({ call }) => {
      await call('GET', '/api/deals')
      const r = await call('PATCH', '/api/deals/5001/stage', { stage: 'closedwon' })
      assert.equal(r.status, 502)
      assert.equal(r.json.code, 'missing_scope')
    })
  })
})

describe('connections', () => {
  test('Disconnect Gmail: the account goes, and no email is left in People or the MCP answers', () =>
    with_({}, async ({ call, truto, dir }) => {
      await call('GET', '/api/people')
      const r = await call('DELETE', '/api/accounts/acct-gmail')
      assert.equal(r.status, 200)
      assert.equal(truto.state.accounts.some((a) => a.id === 'acct-gmail'), false)
      const people = await call('GET', '/api/people')
      assert.ok(people.json.people.every((p) => p.emails.length === 0))
      assert.deepEqual(people.json.problems.map((p) => [p.app, p.code]), [['gmail', 'not_connected']])
      assert.equal(JSON.parse(readFileSync(join(dir, 'crm.json'), 'utf8')).messages['acct-gmail'], undefined)
      const mcp = await call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'find_person', arguments: { query: 'ana.ruiz' } } }, { accept: 'application/json, text/event-stream' })
      const answer = JSON.parse(mcp.json.result.content[0].text)
      assert.deepEqual(answer.people[0].recent_emails, [])
    }))

  test('Disconnect: only an account of this founder', () =>
    with_({}, async ({ call }) => {
      assert.equal((await call('DELETE', '/api/accounts/acct-someone-else')).status, 404)
    }))

  test('Connect: a link token for a new connection, or to reconnect one account', () =>
    with_({}, async ({ call, truto, logs }) => {
      const fresh = await call('POST', '/api/link-token')
      assert.equal(fresh.status, 200)
      assert.match(fresh.json.link_token, /^trtlnk_/)
      assert.deepEqual(callsTo(truto, /\/link-token/)[0].body, { tenant_id: 'solo-founder' })
      const again = await call('POST', '/api/link-token', { integrated_account_id: 'acct-gmail' })
      assert.equal(again.status, 200)
      assert.deepEqual(callsTo(truto, /\/link-token/)[1].body, { integrated_account_id: 'acct-gmail' })
      assert.equal((await call('POST', '/api/link-token', { integrated_account_id: 'acct-other' })).status, 404)
      assert.equal(logs.join('\n').includes('trtlnk_'), false)
    }))

  test('the demo\'s Connect is off outside the demo', () =>
    with_({}, async ({ call }) => {
      assert.equal((await call('POST', '/api/demo/connect', { integration: 'gmail' })).status, 404)
    }))
})

describe('only this computer, only the app\'s own pages', () => {
  test('another host name is refused', () =>
    with_({}, async ({ call }) => {
      const r = await call('GET', '/api/today', undefined, { host: 'evil.example:3000' })
      assert.equal(r.status, 403)
      assert.equal(r.json.code, 'not_local')
    }))

  test('a write from the dev pages (Vite) is taken; one from another site is refused', () =>
    with_({}, async ({ call }) => {
      await call('GET', '/api/deals')
      const dev = await call('PATCH', '/api/deals/5001/stage', { stage: 'contractsent' }, { origin: 'http://localhost:5173' })
      assert.equal(dev.status, 200)
      const own = await call('PATCH', '/api/deals/5001/stage', { stage: 'contractsent' }, { origin: 'http://127.0.0.1:3000' })
      assert.equal(own.status, 200)
      const foreign = await call('PATCH', '/api/deals/5001/stage', { stage: 'closedwon' }, { origin: 'https://evil.example' })
      assert.equal(foreign.status, 403)
      assert.equal(foreign.json.code, 'foreign_origin')
      const mcp = await call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { origin: 'https://evil.example', accept: 'application/json, text/event-stream' })
      assert.equal(mcp.status, 403)
    }))

  test('the API token never reaches the pages or the log', () =>
    with_({ fake: { faults: [{ path: '/proxy/companies', status: 500, times: Infinity }] } }, async ({ call, logs }) => {
      const answers = await Promise.all(['/api/accounts', '/api/today', '/api/people', '/api/deals'].map((p) => call('GET', p)))
      for (const a of answers) assert.equal(a.text.includes(VALID_TOKEN), false)
      assert.ok(logs.length > 0)
      assert.equal(logs.join('\n').includes(VALID_TOKEN), false)
    }))
})
