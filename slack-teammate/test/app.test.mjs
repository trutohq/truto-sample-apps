// The teammate's server against the stand-in for Truto, with the canned
// brain (no AI key): the four examples, the confirm step, where bugs are
// filed, and one plain sentence for each thing that can break.
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { NO_KEY } from '../server/canned.mjs'
import { titleOf } from '../server/text.mjs'
import { VALID_TOKEN } from './fake-truto.mjs'
import { callsTo, startApp } from './helpers.mjs'

const ORIGIN = { origin: 'http://127.0.0.1:5173' }
const LAUNCH = 'C01LAUNCH'

const with_ = async (options, fn) => {
  const t = await startApp(options)
  try {
    await fn(t)
  } finally {
    await t.close()
  }
}
const checkout = (t) => t.truto.state.accounts.find((a) => a.id === 'ia_slack_northwind').data.messages[LAUNCH].find((m) => !m.thread_ts && m.text.startsWith('Checkout fails'))
const ask = (t, text, extra = {}) => t.call('POST', '/api/chat', { text, ...extra }, ORIGIN)
const askAboutThread = async (t, text) => {
  await t.app.listener.poll()
  return ask(t, text, { thread: { channel: LAUNCH, ts: checkout(t).ts } })
}
const issuePosts = (t) => callsTo(t.truto, /^\/proxy\/issues$/).filter((c) => c.method === 'POST')

test('a bug title skips a short opener such as a greeting or "e.g."', () => {
  assert.equal(titleOf('Hi team. Checkout fails on Safari when a saved card is used. Seen twice.'), 'Checkout fails on Safari when a saved card is used.')
  assert.equal(titleOf('e.g. the button fails on every phone we tried'), 'the button fails on every phone we tried')
  assert.equal(titleOf('Hi team.'), 'Hi team.')
  assert.equal(titleOf('Checkout fails on Safari. Seen twice.'), 'Checkout fails on Safari.')
})

describe('the four examples, without an AI key', () => {
  test('what is blocking the launch reads Jira', () =>
    with_({}, async (t) => {
      const r = await ask(t, "what's blocking the launch?")
      assert.equal(r.status, 200, r.text)
      assert.equal(r.json.brain, 'canned')
      assert.match(r.json.text, /^4 open issues are marked as blockers in Jira:/)
      assert.match(r.json.text, /ATLAS-\d+ Checkout fails with a saved card on Safari 18/)
      assert.deepEqual(r.json.reads, [{ app: 'Jira', what: '4 issues' }])
      const activity = (await t.call('GET', '/api/activity')).json.activity
      assert.equal(activity[0].what, 'Read 4 issues')
      assert.equal(activity[0].where, 'Chat')
    }))

  test('find the pricing doc searches Google Drive', () =>
    with_({}, async (t) => {
      const r = await ask(t, 'find the pricing doc')
      assert.equal(r.status, 200, r.text)
      assert.match(r.json.text, /for "pricing":/)
      assert.match(r.json.text, /Pricing 2027/)
    }))

  test('summarise this thread reads the thread once', () =>
    with_({}, async (t) => {
      const r = await askAboutThread(t, 'summarise this thread')
      assert.equal(r.status, 200, r.text)
      assert.match(r.json.text, /^5 messages from Lena Park, Marco Rossi, Tom Becker\./)
      assert.match(r.json.text, /Lena Park started it: "Checkout fails/)
    }))

  test('file a bug from this thread waits for the confirm, then files it once', () =>
    with_({}, async (t) => {
      const r = await askAboutThread(t, 'file a bug from this thread')
      assert.equal(r.status, 200, r.text)
      const [action] = r.json.actions
      assert.equal(action.status, 'pending')
      assert.equal(action.target.label, 'Jira · ATLAS · Bug')
      assert.equal(action.target.accountId, undefined)
      // The first sentence, cut at a word break, never mid-word.
      assert.equal(action.input.title, 'Checkout fails with a saved card on Safari 18: the Pay button spins and then…')
      // In Chat the reader is the one who confirms.
      assert.match(r.json.text, /\. It is filed once you press Confirm\.$/)
      assert.match(action.input.description, /^From the Slack thread in #launch:\nLena Park: Checkout fails/)
      assert.equal(issuePosts(t).length, 0)

      // A double click: one write.
      const [a, b] = await Promise.all([1, 2].map(() => t.call('POST', `/api/actions/${action.id}/confirm`, undefined, ORIGIN)))
      assert.equal(a.json.action.status, 'done')
      assert.equal(b.json.action.status, 'done')
      assert.equal(issuePosts(t).length, 1)
      assert.match(a.json.action.result.key, /^ATLAS-\d+$/)
      // Confirm again later: nothing more is written.
      await t.call('POST', `/api/actions/${action.id}/confirm`, undefined, ORIGIN)
      assert.equal(issuePosts(t).length, 1)
      const cancel = await t.call('POST', `/api/actions/${action.id}/cancel`, undefined, ORIGIN)
      assert.equal(cancel.status, 409)
      assert.equal(cancel.json.error, 'This is done already, so it can\'t be cancelled.')
      const { activity, pending } = (await t.call('GET', '/api/activity')).json
      assert.equal(pending.length, 0)
      assert.match(activity[0].what, /^Filed ATLAS-\d+: Checkout fails/)
    }))

  test('a cancelled bug is never filed', () =>
    with_({}, async (t) => {
      const { json } = await askAboutThread(t, 'file a bug from this thread')
      const id = json.actions[0].id
      assert.equal((await t.call('POST', `/api/actions/${id}/cancel`, undefined, ORIGIN)).json.action.status, 'cancelled')
      const again = await t.call('POST', `/api/actions/${id}/confirm`, undefined, ORIGIN)
      assert.equal(again.status, 409)
      assert.equal(again.json.error, 'This was cancelled, so it can\'t be confirmed.')
      assert.equal(issuePosts(t).length, 0)
    }))

  test('a question it cannot answer gets one sentence', () =>
    with_({}, async (t) => {
      assert.equal((await ask(t, 'what is the weather in Lisbon?')).json.text, NO_KEY)
    }))

  test('summarise without a thread asks for one', () =>
    with_({}, async (t) => {
      assert.equal((await ask(t, 'summarise this thread')).json.text, 'Pick a thread first, then ask again.')
    }))
})

describe('where bugs are filed', () => {
  const fileWith = (config, connected) =>
    with_({ config, fake: connected ? { seed: { connected } } : {} }, async (t) => {
      const r = await askAboutThread(t, 'file a bug from this thread')
      assert.equal(r.status, 200, r.text)
      return r.json
    })

  test('JIRA_PROJECT_KEY picks the project; a project without Bug gets a Task', async () => {
    let json
    await with_({ config: { jiraProjectKey: 'OPS' } }, async (t) => {
      json = (await askAboutThread(t, 'file a bug from this thread')).json
      const done = await t.call('POST', `/api/actions/${json.actions[0].id}/confirm`, undefined, ORIGIN)
      assert.match(done.json.action.result.key, /^OPS-\d+$/)
      assert.equal(issuePosts(t)[0].body.fields.issuetype.name, 'Task')
    })
    assert.equal(json.actions[0].target.label, 'Jira · OPS · Task')
  })

  test('a JIRA_PROJECT_KEY Jira does not have: one sentence, nothing saved', () =>
    with_({ config: { jiraProjectKey: 'NOPE' } }, async (t) => {
      const r = await askAboutThread(t, 'file a bug from this thread')
      assert.equal(r.json.text, 'Jira has no project NOPE. Check JIRA_PROJECT_KEY in the .env file.')
      assert.equal(r.json.actions.length, 0)
    }))

  test('Jira first when both are connected', async () => {
    let json
    await with_({ fake: { seed: { connected: ['slack', 'jira', 'linear'] } } }, async (t) => {
      json = (await askAboutThread(t, 'file a bug from this thread')).json
    })
    assert.equal(json.actions[0].target.label, 'Jira · ATLAS · Bug')
  })

  test('TRACKER=linear files in Linear\'s first team; LINEAR_TEAM_KEY picks another', async () => {
    await with_({ config: { tracker: 'linear' }, fake: { seed: { connected: ['slack', 'jira', 'linear'] } } }, async (t) => {
      const { json } = await askAboutThread(t, 'file a bug from this thread')
      assert.equal(json.actions[0].target.label, 'Linear · ATL')
      const done = await t.call('POST', `/api/actions/${json.actions[0].id}/confirm`, undefined, ORIGIN)
      assert.equal(done.status, 200, done.text)
      assert.match(done.json.action.result.key, /^ATL-\d+$/)
      assert.equal(issuePosts(t).length, 0)
    })
    await with_({ config: { linearTeamKey: 'WEB' }, fake: { seed: { connected: ['slack', 'linear'] } } }, async (t) => {
      const { json } = await askAboutThread(t, 'file a bug from this thread')
      assert.equal(json.actions[0].target.label, 'Linear · WEB')
    })
  })

  test('the answer to the blockers question names the tracker in use', () =>
    with_({ fake: { seed: { connected: ['linear'] } } }, async (t) => {
      assert.match((await ask(t, "what's blocking the launch?")).json.text, /marked as blockers in Linear:/)
    }))
})

describe('a refused write', () => {
  test('shows one sentence, and the next Confirm sends a new key', () =>
    with_({ fake: { faults: [{ path: '/proxy/issues', method: 'POST', status: 400, remote: true }] } }, async (t) => {
      const { json } = await askAboutThread(t, 'file a bug from this thread')
      const id = json.actions[0].id
      const first = await t.call('POST', `/api/actions/${id}/confirm`, undefined, ORIGIN)
      assert.equal(first.status, 502)
      assert.equal(first.json.error, 'Couldn\'t file the issue in Jira. Jira refused this request. Try again; if it keeps happening, the details say why.')
      const second = await t.call('POST', `/api/actions/${id}/confirm`, undefined, ORIGIN)
      assert.equal(second.json.action.status, 'done')
      const keys = issuePosts(t).map((c) => c.headers['idempotency-key'])
      assert.equal(keys.length, 2)
      assert.notEqual(keys[0], keys[1])
    }))
})

describe('what can break, in one sentence', () => {
  test('nothing connected', () =>
    with_({ fake: { seed: { connected: [] } } }, async (t) => {
      const r = await ask(t, "what's blocking the launch?")
      assert.equal(r.status, 409)
      assert.equal(r.json.error, 'Connect Slack, Jira or Linear, or Google Drive on the Connections page first.')
      const accounts = (await t.call('GET', '/api/accounts')).json
      assert.ok(accounts.apps.every((a) => a.account === null))
      assert.equal(accounts.tracker, null)
    }))

  test('one app only: Google Drive', () =>
    with_({ fake: { seed: { connected: ['googledrive'] } } }, async (t) => {
      assert.equal((await ask(t, "what's blocking the launch?")).json.text, 'Connect Jira or Linear on the Connections page first.')
      assert.match((await ask(t, 'find the pricing doc')).json.text, /Pricing 2027/)
      const thread = await ask(t, 'summarise this thread', { thread: { channel: LAUNCH, ts: '1765875600.000000' } })
      assert.equal(thread.status, 400)
    }))

  test('Truto refuses the API token (401)', () =>
    with_({ token: 'wrong-token' }, async (t) => {
      const r = await t.call('GET', '/api/accounts')
      assert.equal(r.status, 502)
      assert.equal(r.json.error, 'Truto didn\'t accept the teammate\'s API token. Check TRUTO_API_TOKEN in the .env file, then restart the teammate.')
    }))

  test('the Truto plan\'s limit (402)', () =>
    with_({ fake: { faults: [{ path: '/proxy/search', status: 402, times: Infinity }] } }, async (t) => {
      const r = await ask(t, "what's blocking the launch?")
      assert.equal(r.json.text, 'Your Truto plan\'s limit is reached. Check your plan and usage in the Truto dashboard, then try again.')
    }))

  test('Jira is busy (429)', () =>
    with_({ fake: { faults: [{ path: '/proxy/search', status: 429, remote: true, times: Infinity }] } }, async (t) => {
      const r = await ask(t, "what's blocking the launch?")
      assert.equal(r.json.text, 'Jira is getting too many calls right now. Wait a minute, then try again.')
    }))

  test('Truto is down (500)', () =>
    with_({ fake: { faults: [{ path: '/integrated-account', status: 500, times: Infinity }] } }, async (t) => {
      const r = await ask(t, 'find the pricing doc')
      assert.equal(r.status, 502)
      assert.equal(r.json.error, 'Truto isn\'t answering right now. Try again in a minute.')
    }))

  test('Google Drive is down (500 from the app)', () =>
    with_({ fake: { faults: [{ path: '/proxy/drive-files', status: 500, remote: true, times: Infinity }] } }, async (t) => {
      const r = await ask(t, 'find the pricing doc')
      assert.equal(r.json.text, 'Google Drive isn\'t answering right now. That\'s on Google Drive\'s side. Try again in a few minutes.')
    }))
})

describe('the server\'s own rules', () => {
  test('answers only on this computer, and takes changes only from its own pages', () =>
    with_({}, async (t) => {
      assert.equal((await t.call('GET', '/api/accounts', undefined, { host: 'teammate.example.com' })).status, 403)
      const foreign = await t.call('POST', '/api/chat', { text: 'hi' }, { origin: 'https://evil.example' })
      assert.equal(foreign.status, 403)
      assert.equal(foreign.json.code, 'foreign_origin')
      assert.equal((await t.call('POST', '/api/chat', JSON.stringify({ text: 'x'.repeat(200_000) }), ORIGIN)).status, 413)
    }))

  test('checks what the chat sends', () =>
    with_({}, async (t) => {
      assert.equal((await ask(t, '   ')).json.error, 'Write a message first.')
      assert.equal((await ask(t, 'x'.repeat(4001))).status, 400)
      assert.equal((await ask(t, 'hi', { conversation_id: '../etc' })).status, 400)
      assert.equal((await ask(t, 'hi', { thread: { channel: LAUNCH, ts: 'nope' } })).status, 400)
      await t.app.listener.poll()
      // #random is not a channel it listens in.
      const random = await ask(t, 'summarise', { thread: { channel: 'C04RANDOM', ts: '1765875600.000000' } })
      assert.equal(random.json.error, 'The teammate reads only threads in the channels it listens in.')
    }))

  test('Disconnect deletes the account and cancels what waits to be written to it', () =>
    with_({}, async (t) => {
      const { json } = await askAboutThread(t, 'file a bug from this thread')
      const r = await t.call('DELETE', '/api/accounts/ia_jira_northwind', undefined, ORIGIN)
      assert.equal(r.status, 200)
      assert.equal(r.json.cancelled, 1)
      assert.equal(t.truto.state.accounts.some((a) => a.id === 'ia_jira_northwind'), false)
      assert.equal((await t.call('GET', `/api/actions/${json.actions[0].id}`)).json.action.status, 'cancelled')
      // The log says it was cancelled, and why.
      const row = (await t.call('GET', '/api/activity')).json.activity[0]
      assert.equal(row.result, 'cancelled')
      assert.equal(row.detail, 'Jira was disconnected')
      assert.equal(row.actionId, json.actions[0].id)
      const accounts = (await t.call('GET', '/api/accounts')).json
      assert.equal(accounts.apps.find((a) => a.key === 'jira').account, null)
      assert.equal((await t.call('DELETE', '/api/accounts/ia_nope', undefined, ORIGIN)).status, 404)
    }))

  test('a link token for a new connection, and for a reconnect', () =>
    with_({}, async (t) => {
      assert.match((await t.call('POST', '/api/link-token', undefined, ORIGIN)).json.link_token, /^trtlnk_/)
      assert.match((await t.call('POST', '/api/link-token', { integrated_account_id: 'ia_jira_northwind' }, ORIGIN)).json.link_token, /^trtlnk_/)
      assert.equal((await t.call('POST', '/api/link-token', { integrated_account_id: 'ia_other' }, ORIGIN)).status, 404)
    }))

  test('the demo\'s Connect answers 404 outside the demo', () =>
    with_({}, async (t) => {
      assert.equal((await t.call('POST', '/api/demo/connect', { integration: 'jira' }, ORIGIN)).status, 404)
    }))

  test('no token in what the pages get, the log or the saved file', () =>
    with_({ fake: { faults: [{ path: '/proxy/search', status: 500, times: 1 }] } }, async (t) => {
      const seen = []
      for (const path of ['/api/accounts', '/api/threads', '/api/activity']) seen.push((await t.call('GET', path)).text)
      seen.push((await ask(t, "what's blocking the launch?")).text)
      seen.push((await askAboutThread(t, 'file a bug from this thread')).text)
      seen.push(t.logs.join('\n'))
      const file = join(t.dir, 'teammate.json')
      seen.push(readFileSync(file, 'utf8'))
      for (const text of seen) assert.equal(text.includes(VALID_TOKEN), false)
      assert.equal(statSync(file).mode & 0o777, 0o600)
    }))
})
