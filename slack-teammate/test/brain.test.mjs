// The teammate with Claude: the tool loop against the stand-in for Claude,
// which refuses what the Messages API refuses (a changed thinking block, a
// tool_use with no tool_result, an unknown tool).
import assert from 'node:assert/strict'
import { afterEach, describe, test } from 'node:test'
import { failure, text, toolUse } from './fake-anthropic.mjs'
import { callsTo, startApp } from './helpers.mjs'

const ORIGIN = { origin: 'http://127.0.0.1:5173' }
const LAUNCH = 'C01LAUNCH'
let t
afterEach(async () => {
  await t?.close()
  t = null
})

const lastUser = (req) => req.messages[req.messages.length - 1]
const resultFor = (req, id) => lastUser(req).content.find((b) => b.type === 'tool_result' && b.tool_use_id === id)
const checkoutThread = (fake) => fake.state.accounts.find((a) => a.id === 'ia_slack_northwind').data.messages[LAUNCH].find((m) => !m.thread_ts && m.text.startsWith('Checkout fails'))
const issuePosts = () => callsTo(t.truto, /^\/proxy\/issues$/).filter((c) => c.method === 'POST')

describe('the teammate with Claude', () => {
  test('a write waits for the confirm, and Claude hears how it ended on the next turn', async () => {
    t = await startApp({
      claude: {
        reply: (req, n) => {
          if (n === 0) return toolUse('read_slack_thread', {}, 'toolu_read')
          if (n === 1) return toolUse('create_issue', { title: 'Checkout fails with a saved card on Safari 18', description: 'From the thread.' }, 'toolu_file')
          if (n === 2) return text('I wrote up the bug. It is filed once the person confirms.')
          return text('It was filed as ATLAS-51.')
        },
      },
    })
    await t.app.listener.poll()
    const parent = checkoutThread(t.truto)
    const first = await t.call('POST', '/api/chat', { text: 'file a bug from this thread', thread: { channel: LAUNCH, ts: parent.ts } }, ORIGIN)
    assert.equal(first.status, 200, first.text)
    assert.equal(first.json.brain, 'claude')
    assert.equal(first.json.actions.length, 1)
    assert.equal(first.json.actions[0].status, 'pending')
    assert.equal(first.json.actions[0].target.label, 'Jira · ATLAS · Bug')
    assert.deepEqual(first.json.reads.map((r) => r.app), ['Slack'])

    // Claude is told at once that nothing was filed yet, and nothing was.
    const requests = t.anthropic.state.requests
    assert.match(resultFor(requests[1], 'toolu_read').content, /Thread in #launch, 5 messages/)
    assert.match(resultFor(requests[2], 'toolu_file').content, /^Saved for the person to confirm; not done yet\. It will go to Jira · ATLAS · Bug/)
    assert.equal(issuePosts().length, 0)

    const confirmed = await t.call('POST', `/api/actions/${first.json.actions[0].id}/confirm`, undefined, ORIGIN)
    assert.equal(confirmed.json.action.status, 'done')
    assert.equal(issuePosts().length, 1)

    // The next turn starts with how it ended; the earlier turns are sent back unchanged.
    const second = await t.call('POST', '/api/chat', { conversation_id: first.json.conversation_id, text: 'did it go in?' }, ORIGIN)
    assert.equal(second.status, 200, second.text)
    const next = requests[3]
    assert.equal(next.messages.length, 7)
    assert.deepEqual(next.messages.slice(0, 5), requests[2].messages)
    // No thread is picked now, yet the Slack tools its earlier turns used are still offered.
    assert.ok(next.tools.some((x) => x.name === 'read_slack_thread'))
    const intro = lastUser(next).content[0].text
    assert.match(intro, /^Since your last answer: The person confirmed, and the issue "Checkout fails with a saved card on Safari 18" was filed as ATLAS-\d+\./)
    assert.equal(lastUser(next).content.at(-1).text, 'did it go in?')
  })

  test('a tool kept from an earlier turn that does not fit now answers with an error', async () => {
    t = await startApp({
      claude: {
        reply: (req, n) => {
          if (n === 0) return toolUse('read_slack_thread', {}, 'toolu_a')
          if (n === 2) return toolUse('read_slack_thread', {}, 'toolu_b')
          return text('OK.')
        },
      },
    })
    await t.app.listener.poll()
    const parent = checkoutThread(t.truto)
    const first = await t.call('POST', '/api/chat', { text: 'summarise this thread', thread: { channel: LAUNCH, ts: parent.ts } }, ORIGIN)
    const second = await t.call('POST', '/api/chat', { conversation_id: first.json.conversation_id, text: 'and again' }, ORIGIN)
    assert.equal(second.status, 200, second.text)
    const result = resultFor(t.anthropic.state.requests[3], 'toolu_b')
    assert.equal(result.is_error, true)
    assert.equal(result.content, 'read_slack_thread can\'t be used now: no Slack thread is picked for this question.')
  })

  test('a cancel reaches Claude on the next turn too', async () => {
    t = await startApp({
      claude: { reply: (req, n) => (n === 0 ? toolUse('create_issue', { title: 'Old docs link', description: 'Broken.' }, 'toolu_x') : text('OK.')) },
    })
    const first = await t.call('POST', '/api/chat', { text: 'file a bug: the docs link is broken' }, ORIGIN)
    await t.call('POST', `/api/actions/${first.json.actions[0].id}/cancel`, undefined, ORIGIN)
    await t.call('POST', '/api/chat', { conversation_id: first.json.conversation_id, text: 'thanks' }, ORIGIN)
    const intro = lastUser(t.anthropic.state.requests.at(-1)).content[0].text
    assert.match(intro, /The person cancelled the issue "Old docs link"; it was not filed\./)
    assert.equal(issuePosts().length, 0)
  })

  test('a tool input that does not fit its schema goes back to Claude as an error', async () => {
    t = await startApp({
      claude: { reply: (req, n) => (n === 0 ? toolUse('create_issue', { title: 'No description' }, 'toolu_bad') : text('Sorry.')) },
    })
    const r = await t.call('POST', '/api/chat', { text: 'file a bug' }, ORIGIN)
    assert.equal(r.status, 200)
    const result = resultFor(t.anthropic.state.requests[1], 'toolu_bad')
    assert.equal(result.is_error, true)
    assert.equal(result.content, 'description is required.')
    assert.equal(r.json.actions.length, 0)
  })

  test('a failed app read goes back to Claude in plain words', async () => {
    t = await startApp({
      fake: { faults: [{ path: '/proxy/drive-files', status: 500, remote: true, times: Infinity }] },
      claude: { reply: (req, n) => (n === 0 ? toolUse('search_docs', { text: 'pricing' }, 'toolu_d') : text('Drive is down.')) },
    })
    const r = await t.call('POST', '/api/chat', { text: 'find the pricing doc' }, ORIGIN)
    assert.equal(r.status, 200)
    const result = resultFor(t.anthropic.state.requests[1], 'toolu_d')
    assert.equal(result.is_error, true)
    assert.match(result.content, /Google Drive isn't answering right now/)
  })

  test('Claude gets only the tools for what is connected', async () => {
    t = await startApp({ fake: { seed: { connected: ['googledrive'] } }, claude: { reply: () => text('Hi.') } })
    await t.call('POST', '/api/chat', { text: 'hello' }, ORIGIN)
    assert.deepEqual(t.anthropic.state.requests[0].tools.map((x) => x.name), ['search_docs', 'read_doc'])
  })

  for (const [name, reply, key, sentence] of [
    ['a wrong key', () => text('x'), 'sk-ant-wrong', /Claude didn't accept the teammate's key\. Check ANTHROPIC_API_KEY/],
    ['Claude being overloaded', () => failure(529, 'overloaded_error'), undefined, /Claude is busy right now/],
    ['a server error at Claude', () => failure(500, 'api_error'), undefined, /Claude isn't answering right now/],
    ['a rate limit at Claude', () => failure(429, 'rate_limit_error'), undefined, /Claude is getting too many requests from this key/],
  ]) {
    test(`${name} shows one sentence, and the conversation stays usable`, async () => {
      let broken = true
      t = await startApp({ claude: { key, reply: (req, n) => (broken ? reply(req, n) : text('Back.')) } })
      const r = await t.call('POST', '/api/chat', { text: 'hello' }, ORIGIN)
      assert.equal(r.status, 502)
      assert.match(r.json.error, sentence)
      assert.doesNotMatch(r.text, /sk-ant/)
      if (key) return
      // The failed turn is dropped as a whole, so the next question follows the last answer.
      broken = false
      const again = await t.call('POST', '/api/chat', { text: 'hello again' }, ORIGIN)
      assert.equal(again.status, 200, again.text)
    })
  }

  test('when Claude can\'t be reached, one sentence says to check the connection', async () => {
    t = await startApp({ claude: { reply: () => text('x') } })
    await t.anthropic.close()
    const r = await t.call('POST', '/api/chat', { text: 'hello' }, ORIGIN)
    assert.equal(r.status, 502)
    assert.equal(r.json.code, 'ai_unreachable')
    assert.match(r.json.error, /The teammate couldn't reach Claude/)
  })

  test('an answer cut at max_tokens keeps its text and says it was cut short', async () => {
    t = await startApp({ claude: { reply: () => ({ content: [{ type: 'text', text: 'The first part' }], stop_reason: 'max_tokens' }) } })
    const r = await t.call('POST', '/api/chat', { text: 'hello' }, ORIGIN)
    assert.equal(r.status, 200)
    assert.equal(r.json.text, 'The first part (The answer was cut short.)')
  })

  test('a tool call cut at max_tokens is not run, and one sentence says why', async () => {
    t = await startApp({
      claude: { reply: () => ({ ...toolUse('create_issue', { title: 'Half' }, 'toolu_cut'), stop_reason: 'max_tokens' }) },
    })
    const r = await t.call('POST', '/api/chat', { text: 'file a bug' }, ORIGIN)
    assert.equal(r.status, 502)
    assert.equal(r.json.code, 'ai_too_long')
    assert.equal(t.anthropic.state.requests.length, 1)
    assert.equal((await t.call('GET', '/api/activity')).json.pending.length, 0)
  })

  test('a refusal is one sentence', async () => {
    t = await startApp({ claude: { reply: () => ({ content: [], stop_reason: 'refusal' }) } })
    const r = await t.call('POST', '/api/chat', { text: 'hello' }, ORIGIN)
    assert.equal(r.json.text, 'I can\'t help with that one.')
  })

  test('a question its tools cannot answer gets Claude\'s own sentence', async () => {
    t = await startApp({ claude: { reply: () => text('My tools can\'t tell what the weather is.') } })
    const r = await t.call('POST', '/api/chat', { text: 'what is the weather?' }, ORIGIN)
    assert.equal(r.json.text, 'My tools can\'t tell what the weather is.')
  })

  test('too many steps stop with a sentence', async () => {
    t = await startApp({ claude: { reply: () => toolUse('search_docs', { text: 'pricing' }) } })
    const r = await t.call('POST', '/api/chat', { text: 'find everything' }, ORIGIN)
    assert.equal(r.status, 502)
    assert.match(r.json.error, /too many steps/)
  })
})
