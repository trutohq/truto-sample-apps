// The app's server against the stand-in for Truto, with the sample data.
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { NO_ARTICLES } from '../server/app.mjs'
import { createCannedDrafter, DRAFT_ERRORS } from '../server/drafter.mjs'
import { VALID_TOKEN } from './fake-truto.mjs'
import { callsTo, withApp } from './helpers.mjs'
import { seedAccounts } from './seed.mjs'

const ready = async ({ call, app }) => {
  const r = await call('POST', '/api/refresh')
  await app.draftsIdle()
  return r
}
const inbox = async (t) => (await t.call('GET', '/api/inbox')).json
const lastComment = (truto, id) => truto.state.accounts.find((a) => a.id === 'acct-zendesk').data.comments[id].at(-1)
const lastPart = (truto, id) => truto.state.accounts.find((a) => a.id === 'acct-intercom').data.conversations.find((c) => c.id === id).conversation_parts.conversation_parts.at(-1)

describe('reading open tickets', () => {
  test('finds every open ticket past hundreds of solved ones, newest first', () =>
    withApp({}, async (t) => {
      const r = await ready(t)
      assert.equal(r.status, 200)
      assert.deepEqual(r.json.problems, [])
      const { tickets } = await inbox(t)
      // 54 Zendesk tickets that are New or Open, and 30 open Intercom conversations.
      assert.equal(tickets.filter((x) => x.app === 'zendesk').length, 54)
      assert.equal(tickets.filter((x) => x.app === 'intercom').length, 30)
      assert.ok(tickets.every((x) => ['new', 'open'].includes(x.status)))
      const times = tickets.map((x) => x.updatedAt)
      assert.deepEqual(times, [...times].sort().reverse())
    }))

  test('the filter and the order are sent to the help desk, not done after a capped list', () =>
    withApp({}, async (t) => {
      await ready(t)
      assert.equal(callsTo(t.truto, /^\/proxy\/tickets$/).length, 0)
      assert.equal(callsTo(t.truto, /^\/proxy\/conversations$/).length, 0)
      const search = callsTo(t.truto, /^\/proxy\/search$/)[0].query
      assert.equal(search.query, 'type:ticket status<pending')
      assert.equal(search.sort_by, 'updated_at')
      assert.equal(search.sort_order, 'desc')
      const ic = callsTo(t.truto, /^\/proxy\/conversation_search$/)[0].query
      assert.equal(ic['query[field]'], 'state')
      assert.equal(ic['query[value]'], 'open')
      assert.equal(ic['sort[order]'], 'descending')
    }))

  test('with a small limit, the newest open tickets show and the page says the list was cut', () =>
    withApp({ app: { maxTickets: 10 } }, async (t) => {
      const r = await ready(t)
      assert.deepEqual(r.json.capped, ['Zendesk tickets', 'Intercom tickets'])
      const { tickets } = await inbox(t)
      assert.equal(tickets.length, 20)
      assert.ok(tickets.every((x) => ['new', 'open'].includes(x.status)))
      assert.equal(tickets[0].id, '1309')
    }))

  test('an Intercom conversation with no title takes its first line, cut at a word with an ellipsis', () =>
    withApp({ autoDrafts: 0 }, async (t) => {
      const { tickets } = await inbox(t)
      const cut = tickets.filter((x) => x.app === 'intercom' && x.subject.endsWith('…'))
      assert.ok(cut.length > 0)
      for (const x of cut) {
        const { json } = await t.call('GET', `/api/tickets/intercom/${x.id}`)
        const first = json.messages[0].text.split('\n')[0]
        assert.ok(x.subject.length <= 80)
        // What is left before the ellipsis ends where a word ends.
        assert.ok(first.startsWith(`${x.subject.slice(0, -1)} `), x.subject)
      }
    }))

  test('what a customer wrote shows as text: no script, no image, no HTML', () =>
    withApp({ autoDrafts: 0 }, async (t) => {
      const { json } = await t.call('GET', '/api/tickets/intercom/950')
      const text = json.messages.map((m) => m.text).join('\n')
      // The customer typed the characters "<img ...>": they stay as text.
      assert.match(text, /shows <img src=x onerror=alert\(1\)> instead/)
      assert.doesNotMatch(text, /alert\("hi"\)|alert\(2\)|<script|<p>/)
      assert.doesNotMatch(json.subject, /<script/)
    }))

  test('Zendesk comments: plain text, the requester\'s name, and internal notes marked', () =>
    withApp({ autoDrafts: 0 }, async (t) => {
      const { tickets } = await inbox(t)
      let json
      for (const x of tickets.filter((y) => y.app === 'zendesk')) {
        json = (await t.call('GET', `/api/tickets/zendesk/${x.id}`)).json
        if (json.messages.some((m) => m.internal)) break
      }
      assert.ok(json.messages.some((m) => m.internal))
      assert.ok(json.customer.name)
      assert.ok(json.messages.every((m) => !/<[a-z]/i.test(m.text)))
      assert.ok(json.messages.every((m) => ['customer', 'agent'].includes(m.author.role)))
    }))

  test('a source link from a help desk is kept only when it is http or https', () =>
    withApp({}, async (t) => {
      const account = t.truto.state.accounts.find((a) => a.id === 'acct-zendesk')
      for (const a of account.data.articles) a.html_url = 'javascript:alert(1)'
      await ready(t)
      const { tickets } = await inbox(t)
      const one = tickets.find((x) => x.app === 'zendesk' && x.state === 'ready')
      const { json } = await t.call('GET', `/api/tickets/zendesk/${one.id}`)
      assert.ok(json.draft.sources.length)
      assert.ok(json.draft.sources.every((s) => s.url === null))
    }))
})

describe('drafts', () => {
  test('each draft cites the articles the app sent, with a confidence', () =>
    withApp({}, async (t) => {
      await ready(t)
      const { tickets } = await inbox(t)
      const one = tickets.find((x) => x.state === 'ready')
      const { json } = await t.call('GET', `/api/tickets/${one.app}/${one.id}`)
      assert.ok(json.draft.reply.length > 20)
      assert.ok(json.draft.sources.length >= 1)
      assert.ok(['high', 'medium'].includes(json.draft.confidence))
      assert.equal(json.draft.needsHuman, false)
    }))

  test('an article id Claude made up is dropped, and the ticket needs a human', () =>
    withApp({ drafter: { draft: async () => ({ reply: 'Try this.', citedIds: ['made-up-1'], confidence: 'high', tone: 'calm', reason: '' }) } }, async (t) => {
      await ready(t)
      const { json } = await t.call('GET', '/api/tickets/zendesk/1309')
      assert.deepEqual(json.draft.sources, [])
      assert.equal(json.draft.needsHuman, true)
      assert.deepEqual(json.draft.reasons, ['No help article the app sent backs this draft.'])
      assert.equal(json.state, 'needs_human')
    }))

  test('an angry customer, and a question no article answers, each need a human', () =>
    withApp({}, async (t) => {
      await ready(t)
      const { tickets } = await inbox(t)
      const reasons = tickets.filter((x) => x.state === 'needs_human').flatMap((x) => x.reasons)
      assert.ok(reasons.includes('The customer sounds angry.'))
      assert.ok(reasons.some((r) => /No help article/.test(r)))
    }))

  test('low confidence needs a human', () =>
    withApp({ drafter: { draft: async ({ articles }) => ({ reply: 'Maybe.', citedIds: [articles[0].id], confidence: 'low', tone: 'calm', reason: '' }) } }, async (t) => {
      await ready(t)
      const first = (await inbox(t)).tickets.find((x) => x.state !== 'not_drafted')
      assert.equal(first.state, 'needs_human')
      assert.deepEqual(first.reasons, ['Claude isn\'t sure about this reply.'])
    }))

  test('only the newest tickets are drafted after a Refresh; opening another drafts it', () =>
    withApp({ autoDrafts: 5, drafter: createCannedDrafter({ delayMs: 20 }) }, async (t) => {
      await ready(t)
      const { tickets } = await inbox(t)
      assert.equal(tickets.filter((x) => x.state !== 'not_drafted').length, 5)
      const old = tickets.at(-1)
      const first = await t.call('GET', `/api/tickets/${old.app}/${old.id}`)
      assert.equal(first.json.draft.state, 'drafting')
      await t.app.draftsIdle()
      const again = await t.call('GET', `/api/tickets/${old.app}/${old.id}`)
      assert.notEqual(again.json.draft.state, 'drafting')
    }))

  test('a Claude error shows its sentence on the ticket, and the ticket needs a human', () =>
    withApp({ drafter: createCannedDrafter({ fail: () => 'ai_busy' }) }, async (t) => {
      await ready(t)
      const { json } = await t.call('GET', '/api/tickets/zendesk/1309')
      assert.equal(json.draft.state, 'error')
      assert.equal(json.draft.error, DRAFT_ERRORS.ai_busy)
      assert.equal(json.state, 'error')
    }))

  test('a ticket too long for Claude has its own sentence', () =>
    withApp({ drafter: createCannedDrafter({ fail: (ticket) => (ticket.id === '1309' ? 'ai_too_large' : null) }) }, async (t) => {
      await ready(t)
      const { json } = await t.call('GET', '/api/tickets/zendesk/1309')
      assert.equal(json.draft.code, 'ai_too_large')
      assert.equal(json.draft.error, 'This ticket is too long for Claude to draft a reply. Answer it yourself, or hand it to a person.')
    }))

  test('no AI key: the tickets show, and each draft says to add the key', () =>
    withApp({ app: { config: { anthropicKey: null, model: 'claude-opus-5-5' } }, drafter: null }, async (t) => {
      await ready(t)
      const { tickets } = await inbox(t)
      assert.equal(tickets.length, 84)
      const one = tickets.find((x) => x.state === 'error')
      assert.deepEqual(one.reasons, [DRAFT_ERRORS.ai_key_missing])
    }))

  test('Draft again writes a new draft; opening the ticket again does not', () => {
    let calls = 0
    const canned = createCannedDrafter()
    const drafter = { draft: (input) => (input.ticket.id === '1309' && calls++, canned.draft(input)) }
    return withApp({ drafter }, async (t) => {
      await ready(t)
      assert.equal(calls, 1)
      await t.call('GET', '/api/tickets/zendesk/1309')
      await t.app.draftsIdle()
      assert.equal(calls, 1)
      const r = await t.call('POST', '/api/tickets/zendesk/1309/draft')
      assert.equal(r.json.draft.state, 'drafting')
      await t.app.draftsIdle()
      assert.equal(calls, 2)
      assert.equal((await t.call('GET', '/api/tickets/zendesk/1309')).json.draft.state, 'ready')
    })
  })

  test('a Refresh after the help desk changed a ticket, with nothing new from the customer, keeps its draft', () => {
    let calls = 0
    const canned = createCannedDrafter()
    const drafter = { draft: (input) => (input.ticket.id === '1309' && calls++, canned.draft(input)) }
    return withApp({ drafter }, async (t) => {
      await ready(t)
      assert.equal(calls, 1)
      const before = (await t.call('GET', '/api/tickets/zendesk/1309')).json.draft.reply
      // An agent tags or assigns the ticket: its updated_at moves, no new comment.
      const zendesk = t.truto.state.accounts.find((a) => a.id === 'acct-zendesk').data
      const tk = zendesk.tickets.find((x) => String(x.id) === '1309')
      tk.updated_at = new Date(Date.parse(tk.updated_at) + 60_000).toISOString()
      await ready(t)
      assert.equal(calls, 1)
      const after = (await t.call('GET', '/api/tickets/zendesk/1309')).json
      assert.equal(after.draft.state, 'ready')
      assert.equal(after.draft.reply, before)
      assert.equal(after.updatedAt, tk.updated_at)
    })
  })
})

describe('posting a reply', () => {
  test('Zendesk: an internal note by default, as plain text, once', () =>
    withApp({}, async (t) => {
      await ready(t)
      const text = 'Hi Diego,\n\nUse a < b.\n\nThe support team'
      const r = await t.call('POST', '/api/tickets/zendesk/1309/post', { text })
      assert.equal(r.status, 200)
      assert.deepEqual(r.json.post.state, 'posted')
      const patch = callsTo(t.truto, /^\/proxy\/tickets\/1309$/).find((c) => c.method === 'PATCH')
      assert.deepEqual(patch.body, { ticket: { comment: { body: text, public: false } } })
      assert.match(patch.headers['idempotency-key'], /^ai-support-[0-9a-f]{40}$/)
      const { json } = await t.call('GET', '/api/tickets/zendesk/1309')
      assert.equal(json.state, 'posted')
    }))

  test('Zendesk: a public reply when chosen', () =>
    withApp({}, async (t) => {
      await ready(t)
      await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'Hello', public: true })
      assert.equal(lastComment(t.truto, 1309).public, true)
    }))

  test('Intercom: escaped HTML, two paragraphs, as a note by default, from the signed-in admin', () =>
    withApp({}, async (t) => {
      await ready(t)
      const r = await t.call('POST', '/api/tickets/intercom/951/post', { text: 'Hi,\n\nType a < b & c\nthen save.' })
      assert.equal(r.status, 200)
      const part = lastPart(t.truto, '951')
      assert.equal(part.body, '<p>Hi,</p><p>Type a &lt; b &amp; c<br>then save.</p>')
      assert.equal(part.part_type, 'note')
      const sent = callsTo(t.truto, /^\/proxy\/conversations\/reply$/)[0]
      assert.equal(sent.query.id, '951')
      assert.equal(sent.body.admin_id, '7001')
      assert.equal(sent.body.type, 'admin')
    }))

  test('Intercom: a public reply is a comment', () =>
    withApp({}, async (t) => {
      await ready(t)
      await t.call('POST', '/api/tickets/intercom/951/post', { text: 'Hello', public: true })
      assert.equal(lastPart(t.truto, '951').part_type, 'comment')
    }))

  test('two clicks at once post once; the second is told it is being posted', () =>
    withApp({ fake: { delayMs: 40 } }, async (t) => {
      await ready(t)
      const [a, b] = await Promise.all([
        t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'Only once' }),
        t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'Only once' }),
      ])
      assert.deepEqual([a.status, b.status].sort(), [200, 409])
      assert.equal([a, b].find((x) => x.status === 409).json.code, 'posting')
      assert.equal(callsTo(t.truto, /^\/proxy\/tickets\/1309$/).filter((c) => c.method === 'PATCH').length, 1)
    }))

  test('after Posted, the same reply to the same place is refused', () =>
    withApp({}, async (t) => {
      await ready(t)
      assert.equal((await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'First' })).status, 200)
      const again = await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'First' })
      assert.equal(again.status, 409)
      assert.equal(again.json.error, 'This reply is already posted.')
      assert.equal(callsTo(t.truto, /^\/proxy\/tickets\/1309$/).filter((c) => c.method === 'PATCH').length, 1)
    }))

  test('after an internal note, the same text can go out as a public reply, once', () =>
    withApp({}, async (t) => {
      await ready(t)
      const note = await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'Your plan is cancelled.' })
      assert.equal(note.status, 200)
      assert.equal(note.json.post.text, 'Your plan is cancelled.')
      const pub = await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'Your plan is cancelled.', public: true })
      assert.equal(pub.status, 200)
      assert.equal((await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'Your plan is cancelled.', public: true })).status, 409)
      assert.equal((await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'Your plan is cancelled.' })).status, 409)
      const patches = callsTo(t.truto, /^\/proxy\/tickets\/1309$/).filter((c) => c.method === 'PATCH')
      assert.deepEqual(patches.map((c) => c.body.ticket.comment.public), [false, true])
      // Each went with its own Idempotency-Key, so Truto doesn't answer the public reply with the note's answer.
      const keys = patches.map((c) => c.headers['idempotency-key'])
      assert.equal(new Set(keys).size, 2)
      const view = (await t.call('GET', '/api/tickets/zendesk/1309')).json.post
      assert.deepEqual([view.state, view.isPublic, view.text], ['posted', true, 'Your plan is cancelled.'])
    }))

  test('Intercom: a note, then the same text as a public reply, each reach Intercom once', () =>
    withApp({}, async (t) => {
      await ready(t)
      assert.equal((await t.call('POST', '/api/tickets/intercom/951/post', { text: 'Hello' })).status, 200)
      assert.equal((await t.call('POST', '/api/tickets/intercom/951/post', { text: 'Hello', public: true })).status, 200)
      const sent = callsTo(t.truto, /^\/proxy\/conversations\/reply$/)
      assert.deepEqual(sent.map((c) => c.body.message_type), ['note', 'comment'])
    }))

  test('Posted lasts across a restart of the app (the store keeps it)', () =>
    withApp({}, async (t) => {
      await ready(t)
      await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'First' })
      const file = join(t.dir, 'support.json')
      assert.equal(statSync(file).mode & 0o777, 0o600)
      const saved = JSON.parse(readFileSync(file, 'utf8'))
      assert.equal(saved.posts['acct-zendesk']['1309'].state, 'posted')
      // Only the last posted reply's text is kept, for the Ticket page.
      assert.equal(saved.posts['acct-zendesk']['1309'].text, 'First')
    }))

  test('a lost connection: the app can\'t tell if it posted, and asks to check before posting again', () =>
    withApp({ fake: { faults: [{ path: '/proxy/tickets/1309', method: 'PATCH', drop: true }] } }, async (t) => {
      await ready(t)
      const r = await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'Hello' })
      assert.equal(r.status, 502)
      assert.equal(r.json.code, 'unconfirmed')
      const again = await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'Hello' })
      assert.equal(again.status, 409)
      assert.equal(again.json.code, 'unconfirmed')
      const checked = await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'Hello', checked: true })
      assert.equal(checked.status, 200)
    }))

  test('a refused post says why, changes nothing, and can be tried again', () =>
    withApp({ fake: { faults: [{ path: '/proxy/tickets/1309', method: 'PATCH', status: 500, remote: true }] } }, async (t) => {
      await ready(t)
      const r = await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'Hello' })
      assert.equal(r.status, 502)
      assert.match(r.json.error, /^Couldn't post to Zendesk\./)
      const { json } = await t.call('GET', '/api/tickets/zendesk/1309')
      assert.equal(json.post, null)
      assert.equal((await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'Hello' })).status, 200)
    }))

  test('an empty or too long reply is refused before anything is sent', () =>
    withApp({}, async (t) => {
      await ready(t)
      assert.equal((await t.call('POST', '/api/tickets/zendesk/1309/post', { text: '  ' })).status, 400)
      assert.equal((await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'x'.repeat(10_001) })).status, 400)
      assert.equal((await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'x', public: 'yes' })).status, 400)
      assert.equal(callsTo(t.truto, /^\/proxy\/tickets\//).filter((c) => c.method === 'PATCH').length, 0)
    }))

  test('the demo sends nothing to a help desk', () =>
    withApp({ app: { config: { demo: true } } }, async (t) => {
      await ready(t)
      const r = await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'Hello' })
      assert.equal(r.status, 200)
      assert.equal(t.truto.state.calls.filter((c) => c.method !== 'GET').length, 0)
    }))

  test('Hand to human marks the ticket, and can be undone', () =>
    withApp({}, async (t) => {
      await ready(t)
      await t.call('POST', '/api/tickets/zendesk/1309/hand', {})
      assert.equal((await t.call('GET', '/api/tickets/zendesk/1309')).json.state, 'handed')
      await t.call('POST', '/api/tickets/zendesk/1309/hand', { handed: false })
      assert.notEqual((await t.call('GET', '/api/tickets/zendesk/1309')).json.state, 'handed')
      assert.equal(t.truto.state.calls.filter((c) => c.method !== 'GET').length, 0)
    }))
})

describe('help center articles', () => {
  test('Zendesk without Help Center: tickets still show, and every Zendesk ticket needs a human', () =>
    withApp({}, async (t) => {
      t.truto.state.accounts.find((a) => a.id === 'acct-zendesk').helpCenter = false
      const r = await ready(t)
      assert.deepEqual(r.json.problems, [])
      assert.equal(r.json.articles.zendesk.problem.error, NO_ARTICLES)
      const { tickets } = await inbox(t)
      const zd = tickets.filter((x) => x.app === 'zendesk' && x.state !== 'not_drafted')
      assert.equal(tickets.filter((x) => x.app === 'zendesk').length, 54)
      assert.ok(zd.length > 0)
      assert.ok(zd.every((x) => x.state === 'needs_human' && x.reasons[0] === NO_ARTICLES))
      assert.ok(tickets.some((x) => x.app === 'intercom' && x.state === 'ready'))
    }))

  test('Intercom without access to articles: one sentence about access, and the tickets stay', () =>
    withApp({}, async (t) => {
      t.truto.state.accounts.find((a) => a.id === 'acct-intercom').articlesForbidden = true
      const r = await ready(t)
      assert.equal(r.json.articles.intercom.problem.code, 'articles_access')
      assert.match(r.json.articles.intercom.problem.error, /can't read your Intercom help center articles/)
      assert.equal((await inbox(t)).tickets.filter((x) => x.app === 'intercom').length, 30)
    }))

  test('an empty help center: the plain sentence', () =>
    withApp({ fake: { seed: { zendesk: { articles: false } } } }, async (t) => {
      const r = await ready(t)
      assert.equal(r.json.articles.zendesk.problem.code, 'no_articles')
      assert.equal(r.json.articles.zendesk.problem.error, NO_ARTICLES)
    }))

  test('draft articles are never used', () =>
    withApp({}, async (t) => {
      const r = await ready(t)
      assert.equal(r.json.articles.zendesk.count, 24)
      assert.equal(r.json.articles.intercom.count, 16)
    }))
})

describe('when something is wrong', () => {
  test('nothing connected: no tickets, no problem lines', () =>
    withApp({ fake: { accounts: [] } }, async (t) => {
      const r = await ready(t)
      assert.deepEqual(r.json.connected, { zendesk: false, intercom: false })
      assert.deepEqual(r.json.problems, [])
      assert.equal((await inbox(t)).tickets.length, 0)
    }))

  test('one help desk only: its tickets alone', () =>
    withApp({ fake: { accounts: seedAccounts({ now: Date.now(), only: ['intercom'] }) } }, async (t) => {
      const r = await ready(t)
      assert.deepEqual(r.json.connected, { zendesk: false, intercom: true })
      assert.ok((await inbox(t)).tickets.every((x) => x.app === 'intercom'))
    }))

  test('a paused account: Reconnect, and the other help desk still shows', () =>
    withApp({}, async (t) => {
      t.truto.state.accounts.find((a) => a.id === 'acct-zendesk').status = 'needs_reauth'
      const r = await ready(t)
      assert.deepEqual(r.json.problems.map((p) => p.code), ['needs_reconnect'])
      assert.ok((await inbox(t)).tickets.length === 30)
    }))

  test('Truto refuses the API token: one plain sentence, and the token never shows', () =>
    withApp({ token: 'wrong-token' }, async (t) => {
      const r = await t.call('POST', '/api/refresh')
      assert.equal(r.status, 502)
      assert.equal(r.json.code, 'truto_token')
      assert.doesNotMatch(r.text, /wrong-token/)
    }))

  test('402 on the Proxy: the plan sentence', () =>
    withApp({ fake: { faults: [{ path: '/proxy/search', status: 402, times: Infinity }] } }, async (t) => {
      const r = await ready(t)
      assert.equal(r.json.problems[0].code, 'plan_limit')
      assert.equal((await inbox(t)).tickets.length, 30)
    }))

  test('429 once: the app waits and tries again', () =>
    withApp({ fake: { rateLimitOnce: ['/proxy/search'] } }, async (t) => {
      const r = await ready(t)
      assert.deepEqual(r.json.problems, [])
      assert.equal(callsTo(t.truto, /^\/proxy\/search$/).length, 2)
    }))

  test('429 that lasts: the busy sentence', () =>
    withApp({ fake: { faults: [{ path: '/proxy/conversation_search', status: 429, remote: true, times: Infinity }] } }, async (t) => {
      const r = await ready(t)
      assert.equal(r.json.problems[0].code, 'app_busy')
      assert.match(r.json.problems[0].error, /^Intercom is getting too many calls/)
    }))

  test('500 from Truto: Truto is down, the tickets are safe', () =>
    withApp({ fake: { faults: [{ path: '/proxy/search', status: 500, times: Infinity }] } }, async (t) => {
      const r = await ready(t)
      assert.equal(r.json.problems[0].code, 'truto_down')
    }))

  test('only on this computer, and writes only from the app\'s own pages', () =>
    withApp({}, async (t) => {
      assert.equal((await t.call('GET', '/api/accounts', undefined, { host: 'evil.example' })).status, 403)
      assert.equal((await t.call('POST', '/api/refresh', undefined, { origin: 'https://evil.example' })).status, 403)
      assert.equal((await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'x' }, { origin: 'https://evil.example' })).status, 403)
    }))
})

describe('connections', () => {
  test('link token: made on the server, not cached, never logged', () =>
    withApp({}, async (t) => {
      const r = await t.call('POST', '/api/link-token', {})
      assert.equal(r.status, 200)
      assert.match(r.json.link_token, /^trtlnk_/)
      assert.equal(r.headers.get('cache-control'), 'no-store')
      assert.equal(callsTo(t.truto, /^\/link-token$/)[0].body.tenant_id, 'support-team')
      await ready(t)
      await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'Hello' })
      const logged = t.logs.join('\n')
      assert.doesNotMatch(logged, new RegExp(r.json.link_token))
      assert.doesNotMatch(logged, new RegExp(VALID_TOKEN))
    }))

  test('reconnect: a link token for an account of the team only', () =>
    withApp({}, async (t) => {
      assert.equal((await t.call('POST', '/api/link-token', { integrated_account_id: 'acct-zendesk' })).status, 200)
      assert.equal((await t.call('POST', '/api/link-token', { integrated_account_id: 'acct-other' })).status, 404)
    }))

  test('Disconnect deletes the account in Truto and forgets what the app read', () =>
    withApp({}, async (t) => {
      await ready(t)
      await t.call('POST', '/api/tickets/zendesk/1309/post', { text: 'Hello' })
      const r = await t.call('DELETE', '/api/accounts/acct-zendesk')
      assert.equal(r.status, 200)
      assert.equal(t.truto.state.accounts.some((a) => a.id === 'acct-zendesk'), false)
      assert.ok((await inbox(t)).tickets.every((x) => x.app === 'intercom'))
      const saved = JSON.parse(readFileSync(join(t.dir, 'support.json'), 'utf8'))
      assert.equal(saved.posts['acct-zendesk'], undefined)
      assert.equal((await t.call('DELETE', '/api/accounts/acct-zendesk')).status, 404)
    }))

  test('accounts: each help desk, connected or not', () =>
    withApp({ fake: { accounts: seedAccounts({ now: Date.now(), only: ['zendesk'] }) } }, async (t) => {
      const { json } = await t.call('GET', '/api/accounts')
      assert.deepEqual(
        json.apps.map((a) => [a.key, a.account?.status || null]),
        [
          ['zendesk', 'connected'],
          ['intercom', null],
        ]
      )
    }))

  test('the demo\'s Connect puts a sample account back; elsewhere it is not there', () =>
    withApp({}, async (t) => {
      assert.equal((await t.call('POST', '/api/demo/connect', { integration: 'zendesk' })).status, 404)
    }))
})
