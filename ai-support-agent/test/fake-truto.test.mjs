// The stand-in refuses what Truto and the help desks behind it refuse: one
// test per refusal, so a test against the stand-in can't pass where the real
// API fails.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { NOW } from './helpers.mjs'
import { seedAccounts, TENANT_ID } from './seed.mjs'

let fake
const call = async (method, path, { body, token = VALID_TOKEN, headers = {} } = {}) => {
  const response = await fetch(fake.url + path, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: response.status, body: await response.json().catch(() => null), headers: response.headers }
}
const zd = (path, account = 'acct-zendesk') => `/proxy/${path}${path.includes('?') ? '&' : '?'}integrated_account_id=${account}`
const ic = (path, account = 'acct-intercom') => zd(path, account)
const SEARCH = 'conversation_search?query%5Bfield%5D=state&query%5Boperator%5D=%3D&query%5Bvalue%5D=open'

describe('the stand-in for Truto', () => {
  before(async () => {
    const accounts = seedAccounts({ now: NOW })
    accounts.push({ ...accounts[0], id: 'acct-paused', status: 'needs_reauth' })
    // A Zendesk without Help Center, and an Intercom connection without access to articles.
    accounts.push({ ...accounts[0], id: 'acct-nohc', helpCenter: false })
    accounts.push({ ...accounts[1], id: 'acct-noarticles', articlesForbidden: true })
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
      assert.equal((await call('POST', '/link-token', { body: { integrated_account_id: 'acct-zendesk', tenant_id: TENANT_ID } })).status, 400)
      assert.equal((await call('POST', '/link-token', { body: { integrated_account_id: 'acct-nope' } })).status, 404)
      assert.equal((await call('POST', '/link-token', { body: { tenant_id: TENANT_ID } })).status, 201)
    })

    test('the account list leaves out the data and the test switches', async () => {
      const r = await call('GET', `/integrated-account?tenant_id=${TENANT_ID}`)
      assert.equal(r.status, 200)
      assert.ok(r.body.result.every((a) => !('data' in a) && !('helpCenter' in a) && !('articlesForbidden' in a)))
    })

    test('DELETE an unknown account: 404', async () => {
      assert.equal((await call('DELETE', '/integrated-account/acct-nope')).status, 404)
    })

    test('a Proxy call without integrated_account_id: 400', async () => {
      const r = await call('GET', '/proxy/tickets')
      assert.equal(r.status, 400)
      assert.match(r.body.message, /integrated_account_id is required/)
    })

    test('a Proxy call for an unknown account: 404', async () => {
      assert.equal((await call('GET', zd('tickets', 'acct-nope'))).status, 404)
    })

    test('a paused account: 401 integrated_account_needs_reauth', async () => {
      const r = await call('GET', zd('tickets', 'acct-paused'))
      assert.equal(r.status, 401)
      assert.equal(r.body.truto_error_code, 'integrated_account_needs_reauth')
    })

    test('a method the resource does not have: 400', async () => {
      assert.equal((await call('DELETE', zd('tickets/1300'))).status, 400)
      assert.equal((await call('POST', ic('conversations/close'), { body: {} })).status, 400)
      // Intercom has no Zendesk resources, and the other way round.
      assert.equal((await call('GET', ic('help_center_articles'))).status, 400)
      assert.equal((await call('GET', zd('conversations'))).status, 400)
    })

    test('the same Idempotency-Key gives the first answer again, and changes nothing', async () => {
      const headers = { 'Idempotency-Key': 'same-key' }
      const body = { ticket: { comment: { body: 'Once only', public: false } } }
      const first = await call('PATCH', zd('tickets/1290'), { body, headers })
      const second = await call('PATCH', zd('tickets/1290'), { body, headers })
      assert.equal(first.status, 200)
      assert.deepEqual(second.body, first.body)
      const comments = await call('GET', zd('ticket_comments?ticket_id=1290'))
      assert.equal(comments.body.result.filter((c) => c.body === 'Once only').length, 1)
    })
  })

  describe('Zendesk through the Proxy', () => {
    test('the ticket list starts with the oldest, solved ones first', async () => {
      const r = await call('GET', zd('tickets?limit=100'))
      assert.equal(r.status, 200)
      assert.ok(r.body.result.every((t) => t.status === 'solved' || t.status === 'closed'))
      assert.ok(r.body.next_cursor)
    })

    test('search: 400 without a query', async () => {
      const r = await call('GET', zd('search'))
      assert.equal(r.status, 400)
      assert.match(r.body.message, /query is required/)
    })

    test('search: 400 for a sort Zendesk does not have', async () => {
      const r = await call('GET', zd(`search?query=${encodeURIComponent('type:ticket')}&sort_by=subject`))
      assert.equal(r.status, 400)
      assert.equal(r.body.error, 'InvalidSearchParameter')
    })

    test('search: status<pending finds new and open tickets, newest first', async () => {
      const r = await call('GET', zd(`search?query=${encodeURIComponent('type:ticket status<pending')}&sort_by=updated_at&sort_order=desc&limit=100`))
      assert.equal(r.status, 200)
      assert.equal(r.body.result.length, 54)
      assert.ok(r.body.result.every((t) => t.status === 'new' || t.status === 'open'))
      const times = r.body.result.map((t) => t.updated_at)
      assert.deepEqual(times, [...times].sort().reverse())
    })

    test('ticket_comments: 400 without ticket_id, 404 for an unknown ticket', async () => {
      assert.equal((await call('GET', zd('ticket_comments'))).status, 400)
      const r = await call('GET', zd('ticket_comments?ticket_id=1'))
      assert.equal(r.status, 404)
      assert.equal(r.body.error, 'RecordNotFound')
      assert.equal(r.body.truto_is_remote_error, true)
    })

    test('a reply to an unknown ticket: 404 RecordNotFound', async () => {
      const r = await call('PATCH', zd('tickets/1'), { body: { ticket: { comment: { body: 'Hi' } } } })
      assert.equal(r.status, 404)
      assert.equal(r.body.error, 'RecordNotFound')
    })

    test('a reply without a comment body: 422 RecordInvalid', async () => {
      const r = await call('PATCH', zd('tickets/1301'), { body: { ticket: { comment: { body: '  ' } } } })
      assert.equal(r.status, 422)
      assert.equal(r.body.error, 'RecordInvalid')
    })

    test('a reply to a closed ticket: 422 RecordInvalid', async () => {
      const closed = fake.state.accounts[0].data.tickets.find((t) => t.status === 'closed')
      const r = await call('PATCH', zd(`tickets/${closed.id}`), { body: { ticket: { comment: { body: 'Hi' } } } })
      assert.equal(r.status, 422)
      assert.match(JSON.stringify(r.body.details), /closed/)
    })

    test('a reply keeps its body and whether it is public', async () => {
      const r = await call('PATCH', zd('tickets/1302'), { body: { ticket: { comment: { body: 'Line one\nLine <two>', public: false } } } })
      assert.equal(r.status, 200)
      const comments = await call('GET', zd('ticket_comments?ticket_id=1302'))
      const added = comments.body.result.at(-1)
      assert.equal(added.body, 'Line one\nLine <two>')
      assert.equal(added.public, false)
    })

    test('Help Center turned off: 404 on the articles', async () => {
      const r = await call('GET', zd('help_center_articles', 'acct-nohc'))
      assert.equal(r.status, 404)
      assert.equal(r.body.truto_is_remote_error, true)
    })
  })

  describe('Intercom through the Proxy', () => {
    test('conversation search: 400 without a query', async () => {
      const r = await call('GET', ic('conversation_search'))
      assert.equal(r.status, 400)
      assert.equal(r.body.type, 'error.list')
    })

    test('conversation search: 400 for an operator Intercom does not have', async () => {
      const r = await call('GET', ic('conversation_search?query%5Bfield%5D=state&query%5Boperator%5D=LIKE&query%5Bvalue%5D=open'))
      assert.equal(r.status, 400)
      assert.equal(r.body.errors[0].code, 'parameter_invalid')
    })

    test('conversation search: state open, newest first, without the parts', async () => {
      const r = await call('GET', ic(`${SEARCH}&sort%5Bfield%5D=updated_at&sort%5Border%5D=descending&limit=100`))
      assert.equal(r.status, 200)
      assert.equal(r.body.result.length, 30)
      assert.ok(r.body.result.every((c) => c.state === 'open' && !('conversation_parts' in c)))
      const times = r.body.result.map((c) => c.updated_at)
      assert.deepEqual(times, [...times].sort((a, b) => b - a))
    })

    test('an unknown conversation: 404 not_found', async () => {
      const r = await call('GET', ic('conversations/1'))
      assert.equal(r.status, 404)
      assert.equal(r.body.errors[0].code, 'not_found')
    })

    test('reply: 400 without the conversation id', async () => {
      const r = await call('POST', ic('conversations/reply'), { body: { type: 'admin', admin_id: '7001', message_type: 'note', body: 'Hi' } })
      assert.equal(r.status, 400)
    })

    test('reply: 400 for a message type Intercom does not have', async () => {
      const r = await call('POST', ic('conversations/reply?id=951'), { body: { type: 'admin', admin_id: '7001', message_type: 'email', body: 'Hi' } })
      assert.equal(r.status, 400)
      assert.equal(r.body.errors[0].code, 'parameter_invalid')
    })

    test('reply: 400 without admin_id, 404 for an unknown admin', async () => {
      const missing = await call('POST', ic('conversations/reply?id=951'), { body: { type: 'admin', message_type: 'note', body: 'Hi' } })
      assert.equal(missing.status, 400)
      const unknown = await call('POST', ic('conversations/reply?id=951'), { body: { type: 'admin', admin_id: '1', message_type: 'note', body: 'Hi' } })
      assert.equal(unknown.status, 404)
    })

    test('reply: 400 for an empty body', async () => {
      const r = await call('POST', ic('conversations/reply?id=951'), { body: { type: 'admin', admin_id: '7001', message_type: 'note', body: ' ' } })
      assert.equal(r.status, 400)
      assert.equal(r.body.errors[0].code, 'parameter_not_found')
    })

    test('reply: the body is kept as it came', async () => {
      const r = await call('POST', ic('conversations/reply?id=952'), { body: { type: 'admin', admin_id: '7001', message_type: 'comment', body: '<p>One</p><p>Two</p>' } })
      assert.equal(r.status, 200)
      assert.equal(r.body.conversation_parts.conversation_parts.at(-1).body, '<p>One</p><p>Two</p>')
    })

    test('no access to articles: 403 token_unauthorized', async () => {
      const r = await call('GET', ic('articles', 'acct-noarticles'))
      assert.equal(r.status, 403)
      assert.equal(r.body.errors[0].code, 'token_unauthorized')
    })
  })

  describe('failures on purpose', () => {
    test('a 429 once, with Retry-After, then the answer', async () => {
      const limited = await startFakeTruto({ now: () => NOW, rateLimitOnce: ['/proxy/me'] })
      try {
        const first = await fetch(`${limited.url}/proxy/me?integrated_account_id=acct-intercom`, { headers: { Authorization: `Bearer ${VALID_TOKEN}` } })
        assert.equal(first.status, 429)
        assert.equal(first.headers.get('retry-after'), '1')
        const second = await fetch(`${limited.url}/proxy/me?integrated_account_id=acct-intercom`, { headers: { Authorization: `Bearer ${VALID_TOKEN}` } })
        assert.equal(second.status, 200)
      } finally {
        await limited.close()
      }
    })
  })
})
