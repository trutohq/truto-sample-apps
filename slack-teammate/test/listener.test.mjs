// How the teammate hears Slack: what it answers, what it skips, how many
// calls it makes, and that nothing reaches Slack before a person confirms.
import assert from 'node:assert/strict'
import { afterEach, describe, test } from 'node:test'
import { callsPerDay } from '../server/listener.mjs'
import { callsTo, NOW, startApp } from './helpers.mjs'
import { BOT_USER_ID } from './seed.mjs'

const LAUNCH = 'C01LAUNCH'
const MENTION = `<@${BOT_USER_ID}>`
let t
afterEach(async () => {
  await t?.close()
  t = null
})

const parentOf = (fake, channel, text) => fake.state.accounts.find((a) => a.id === 'ia_slack_northwind').data.messages[channel].find((m) => !m.thread_ts && m.text.startsWith(text))
const pending = async () => (await t.call('GET', '/api/activity')).json.pending
const chatCalls = () => callsTo(t.truto, /^\/proxy\/chat$/)

describe('the Slack listener', () => {
  test('answers a new mention, and posts nothing until the person confirms', async () => {
    t = await startApp()
    await t.app.listener.poll()
    t.clock.now += 60_000
    t.truto.slackSay({ channel: LAUNCH, user: 'U01PRIYA', text: `${MENTION} what's blocking the launch?`, at: t.clock.now })
    await t.app.listener.poll()
    // Several more polls: still nothing is posted on its own.
    for (let i = 0; i < 3; i++) {
      t.clock.now += 60_000
      await t.app.listener.poll()
    }
    const waiting = await pending()
    assert.equal(waiting.length, 1)
    assert.equal(waiting[0].kind, 'post_message')
    assert.match(waiting[0].input.text, /4 open issues are marked as blockers/)
    assert.deepEqual(waiting[0].target.inReplyTo, { who: 'Priya Shah', text: '@teammate what\'s blocking the launch?' })
    // The Chat page's thread list shows names, not Slack's <@id> markup.
    const threads = (await t.call('GET', '/api/threads')).json.threads
    const asked = threads.find((x) => x.ts === waiting[0].target.threadTs)
    assert.equal(asked.text, '@teammate what\'s blocking the launch?')
    assert.equal(asked.replies, null)
    assert.ok(threads.some((x) => x.replies === '1 reply'))
    assert.ok(threads.filter((x) => x.replyCount > 1).every((x) => x.replies === `${x.replyCount} replies`))
    assert.equal(chatCalls().length, 0)
    assert.equal(t.truto.state.slackPosts.length, 0)

    const confirmed = await t.call('POST', `/api/actions/${waiting[0].id}/confirm`, undefined, { origin: 'http://127.0.0.1:5173' })
    assert.equal(confirmed.status, 200)
    assert.equal(confirmed.json.action.status, 'done')
    assert.equal(chatCalls().length, 1)
    assert.equal(t.truto.state.slackPosts[0].thread_ts, waiting[0].target.threadTs)
  })

  test('answers a mention in a reply to a thread that started before the teammate did', async () => {
    t = await startApp()
    await t.app.listener.poll()
    const parent = parentOf(t.truto, LAUNCH, 'Checkout fails')
    t.clock.now += 60_000
    t.truto.slackSay({ channel: LAUNCH, user: 'U04TOM', text: `${MENTION} summarise this thread`, threadTs: parent.ts, at: t.clock.now })
    await t.app.listener.poll()
    const waiting = await pending()
    assert.equal(waiting.length, 1)
    assert.equal(waiting[0].target.threadTs, parent.ts)
    assert.match(waiting[0].input.text, /6 messages from Lena Park, Marco Rossi, Tom Becker/)
    // The waiting reply says who asked what, and names the thread by its first words.
    assert.deepEqual(waiting[0].target.inReplyTo, { who: 'Tom Becker', text: '@teammate summarise this thread' })
    assert.equal(waiting[0].target.label, 'Slack · #launch thread "Checkout fails with a saved card on Safari 18…"')
    // The thread it read for the mention is the one the answer used: one replies call.
    assert.equal(callsTo(t.truto, /conversation-replies/).length, 1)
  })

  test('skips a mention in a thread that started before the window (7 days)', async () => {
    t = await startApp()
    await t.app.listener.poll()
    const old = parentOf(t.truto, LAUNCH, 'Kick-off for Atlas 2.0')
    t.clock.now += 60_000
    t.truto.slackSay({ channel: LAUNCH, user: 'U04TOM', text: `${MENTION} summarise this thread`, threadTs: old.ts, at: t.clock.now })
    await t.app.listener.poll()
    assert.equal((await pending()).length, 0)
    assert.equal(callsTo(t.truto, /conversation-replies/).length, 0)
  })

  test('does not answer what was said before it started, nor its own messages', async () => {
    t = await startApp()
    t.truto.slackSay({ channel: LAUNCH, user: 'U01PRIYA', text: `${MENTION} what's blocking the launch?`, at: NOW - 3_600_000 })
    t.truto.slackSay({ channel: LAUNCH, user: BOT_USER_ID, text: `${MENTION} hello me`, at: NOW + 1000 })
    await t.app.listener.poll()
    t.clock.now += 60_000
    await t.app.listener.poll()
    assert.equal((await pending()).length, 0)
  })

  test('reads a thread\'s replies only when it has new ones', async () => {
    t = await startApp()
    await t.app.listener.poll()
    t.clock.now += 60_000
    await t.app.listener.poll()
    assert.equal(callsTo(t.truto, /conversation-replies/).length, 0)
    const parent = parentOf(t.truto, LAUNCH, 'Launch date check')
    t.truto.slackSay({ channel: LAUNCH, user: 'U03AISHA', text: 'Pricing page done.', threadTs: parent.ts, at: t.clock.now })
    t.clock.now += 60_000
    await t.app.listener.poll()
    assert.equal(callsTo(t.truto, /conversation-replies/).length, 1)
    t.clock.now += 60_000
    await t.app.listener.poll()
    assert.equal(callsTo(t.truto, /conversation-replies/).length, 1)
    // Each poll reads each channel once, from the window's start.
    const history = callsTo(t.truto, /conversation-history/)
    assert.equal(history.length, 8)
    assert.equal(history[0].query.oldest, `${Math.floor((NOW - 7 * 86_400_000) / 1000)}.000000`)
  })

  test('"file a bug from this thread": the issue and the reply both wait, and the reply says who confirms', async () => {
    t = await startApp()
    await t.app.listener.poll()
    const parent = parentOf(t.truto, LAUNCH, 'Checkout fails')
    t.clock.now += 60_000
    t.truto.slackSay({ channel: LAUNCH, user: 'U05LENA', text: `${MENTION} file a bug from this thread`, threadTs: parent.ts, at: t.clock.now })
    await t.app.listener.poll()
    const waiting = await pending()
    assert.deepEqual(waiting.map((a) => a.kind).sort(), ['create_issue', 'post_message'])
    const issue = waiting.find((a) => a.kind === 'create_issue')
    const reply = waiting.find((a) => a.kind === 'post_message')
    assert.equal(issue.target.label, 'Jira · ATLAS · Bug')
    assert.match(reply.input.text, /Waiting for the person who runs the teammate to confirm: http:\/\/127\.0\.0\.1:3000\/activity#act_/)
    assert.ok(reply.input.text.includes(issue.id))
    // In Slack someone else confirms, so the answer says who.
    assert.ok(reply.input.text.includes('It is filed after the person who runs the teammate confirms it.'))
    assert.equal(callsTo(t.truto, /^\/proxy\/issues$/).filter((c) => c.method === 'POST').length, 0)
    assert.equal(chatCalls().length, 0)
  })

  test('says where it listens and about how many calls a day', async () => {
    t = await startApp()
    await t.app.listener.poll()
    const { json } = await t.call('GET', '/api/accounts')
    assert.equal(json.slack.state, 'listening')
    assert.equal(json.slack.sentence, 'Listening in #launch, #eng · about 2,880 Truto calls a day')
  })

  test('logs the estimated calls a day and a month when it starts', async () => {
    t = await startApp()
    t.app.listener.start()
    await t.app.listener.close()
    assert.ok(t.logs.some((l) => /About 2,880 Truto calls a day, about 86,400 a month/.test(l) && /25,000 calls a month/.test(l)))
  })

  test('without SLACK_CHANNELS it listens nowhere and makes no Slack call', async () => {
    t = await startApp({ config: { slack: { channels: [] } } })
    t.app.listener.start()
    await t.app.listener.poll()
    const { json } = await t.call('GET', '/api/accounts')
    assert.equal(json.slack.state, 'off')
    assert.match(json.slack.sentence, /Set SLACK_CHANNELS/)
    assert.equal(callsTo(t.truto, /^\/proxy\//).length, 0)
  })

  test('says when the bot is not in a channel, and keeps listening in the others', async () => {
    t = await startApp({ config: { slack: { channels: ['launch', 'random', 'nope'] } } })
    await t.app.listener.poll()
    const { json } = await t.call('GET', '/api/accounts')
    const problems = Object.fromEntries(json.slack.channels.map((c) => [c.name, c.problem]))
    assert.equal(problems.launch, null)
    assert.match(problems.random, /Invite @teammate to #random/)
    assert.match(problems.nope, /can't see #nope/)
    assert.deepEqual(callsTo(t.truto, /conversation-history/).map((c) => c.query.channel), ['C01LAUNCH'])
  })

  test('Slack\'s "200, ok: false" refusal: not_in_channel marks that channel with its problem', async () => {
    t = await startApp({ fake: { slackOkFalse: true } })
    await t.app.listener.poll()
    const slack = t.truto.state.accounts.find((a) => a.id === 'ia_slack_northwind')
    slack.data.channels.find((c) => c.id === LAUNCH).member = false
    t.clock.now += 60_000
    await t.app.listener.poll()
    const { json } = await t.call('GET', '/api/accounts')
    const problems = Object.fromEntries(json.slack.channels.map((c) => [c.name, c.problem]))
    assert.match(problems.launch, /Invite @teammate to #launch/)
    assert.equal(problems.eng, null)
    assert.equal(json.slack.state, 'listening')
  })

  test('Slack\'s "200, ok: false" refusal: missing_scope stops the listener and says why', async () => {
    t = await startApp({ fake: { slackOkFalse: true } })
    t.truto.state.accounts.find((a) => a.id === 'ia_slack_northwind').missingScopes = ['channels:history']
    await t.app.listener.poll()
    const { json } = await t.call('GET', '/api/accounts')
    assert.equal(json.slack.state, 'stopped')
    assert.match(json.slack.sentence, /Slack did not give the teammate all the access it needs/)
  })

  test('on a plan limit it stops polling and says why, until "Start listening again"', async () => {
    t = await startApp({ fake: { faults: [{ path: '/proxy/conversation-history', status: 402, times: 1 }] } })
    await t.app.listener.poll()
    let { json } = await t.call('GET', '/api/accounts')
    assert.equal(json.slack.state, 'stopped')
    assert.match(json.slack.sentence, /Truto plan's limit is reached/)
    const before = t.truto.state.calls.length
    t.clock.now += 60_000
    await t.app.listener.poll()
    assert.equal(t.truto.state.calls.length, before)
    ;({ json } = await t.call('POST', '/api/listener/resume', undefined, { origin: 'http://127.0.0.1:5173' }))
    assert.equal(json.slack.state, 'listening')
  })

  test('when Slack says ratelimited it waits as long as Retry-After says', async () => {
    t = await startApp({
      fake: { faults: [{ path: '/proxy/conversation-history', status: 429, remote: true, headers: { 'Retry-After': '120' }, body: { ok: false, error: 'ratelimited', truto_is_remote_error: true } }] },
    })
    await t.app.listener.poll()
    const { json } = await t.call('GET', '/api/accounts')
    assert.equal(json.slack.state, 'limited')
    assert.equal(json.slack.sentence, 'Slack is limiting reads; answers can take 2 minutes.')
    const before = callsTo(t.truto, /conversation-history/).length
    t.clock.now += 60_000
    await t.app.listener.poll()
    assert.equal(callsTo(t.truto, /conversation-history/).length, before)
    t.clock.now += 61_000
    await t.app.listener.poll()
    assert.ok(callsTo(t.truto, /conversation-history/).length > before)
  })
})

describe('the Slack listener, as a distributed app', () => {
  const distributed = { fake: { slackDistributed: true }, config: { slack: { channels: ['launch', 'eng'], mode: 'distributed' } } }

  test('reads once a minute, round-robin, 15 messages a read, and never trips Slack\'s limit', async () => {
    t = await startApp(distributed)
    await t.app.listener.poll()
    t.clock.now += 30_000
    await t.app.listener.poll()
    let reads = callsTo(t.truto, /conversation-(history|replies)/)
    assert.equal(reads.length, 1)
    assert.equal(reads[0].query.limit, '15')
    t.clock.now += 30_000
    await t.app.listener.poll()
    reads = callsTo(t.truto, /conversation-(history|replies)/)
    assert.deepEqual(reads.map((c) => c.query.channel), ['C01LAUNCH', 'C02ENG'])
    assert.ok(!t.logs.some((l) => /limiting reads/.test(l)))
  })

  test('says answers can take minutes while reads queue up', async () => {
    t = await startApp(distributed)
    await t.app.listener.poll()
    const { json } = await t.call('GET', '/api/accounts')
    assert.equal(json.slack.state, 'limited')
    // Two channels, one read a minute each.
    assert.equal(json.slack.sentence, 'Slack is limiting reads; answers can take 2 minutes.')
  })

  test('answers a reply mention from the replies it read, with no second read', async () => {
    t = await startApp(distributed)
    // Two polls a minute apart read both channels once.
    await t.app.listener.poll()
    t.clock.now += 60_000
    await t.app.listener.poll()
    const parent = parentOf(t.truto, LAUNCH, 'Checkout fails')
    t.truto.slackSay({ channel: LAUNCH, user: 'U04TOM', text: `${MENTION} summarise this thread`, threadTs: parent.ts, at: t.clock.now + 1000 })
    for (let i = 0; i < 3; i++) {
      t.clock.now += 60_000
      await t.app.listener.poll()
    }
    const waiting = await pending()
    assert.equal(waiting.length, 1)
    assert.match(waiting[0].input.text, /Tom Becker started it|from Lena Park, Tom Becker/)
    // launch, eng, launch (sees the new reply), eng, then the thread: one read a minute.
    assert.deepEqual(
      callsTo(t.truto, /^\/proxy\/conversation-/).map((c) => `${c.path.slice(20)}:${c.query.channel}`),
      ['history:C01LAUNCH', 'history:C02ENG', 'history:C01LAUNCH', 'history:C02ENG', 'replies:C01LAUNCH']
    )
  })

  test('answers a mention after more than 15 new replies: it reads on from where it stopped', async () => {
    t = await startApp(distributed)
    await t.app.listener.poll()
    t.clock.now += 60_000
    await t.app.listener.poll()
    const parent = parentOf(t.truto, LAUNCH, 'Checkout fails')
    for (let i = 0; i < 17; i++) t.truto.slackSay({ channel: LAUNCH, user: 'U05LENA', text: `Still failing, try ${i + 1}.`, threadTs: parent.ts, at: t.clock.now + 1000 })
    t.truto.slackSay({ channel: LAUNCH, user: 'U04TOM', text: `${MENTION} summarise this thread`, threadTs: parent.ts, at: t.clock.now + 2000 })
    for (let i = 0; i < 8; i++) {
      t.clock.now += 61_000
      await t.app.listener.poll()
    }
    const waiting = await pending()
    assert.equal(waiting.length, 1)
    // The second replies read starts after the last reply the first one read.
    const replies = callsTo(t.truto, /conversation-replies/)
    assert.ok(replies.length >= 2)
    assert.ok(replies[1].query.oldest > replies[0].query.oldest)
  })

  test('callsPerDay: channels × polls, capped at one read a minute when distributed', () => {
    assert.equal(callsPerDay({ channels: 2, pollSeconds: 60, mode: 'internal' }), 2880)
    assert.equal(callsPerDay({ channels: 3, pollSeconds: 60, mode: 'distributed' }), 1440)
    assert.equal(callsPerDay({ channels: 1, pollSeconds: 300, mode: 'internal' }), 288)
  })
})
