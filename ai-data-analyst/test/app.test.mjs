// The app's own server, end to end against the Truto and Anthropic
// stand-ins: its guards, every break-it case, and that no secret leaves it.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { startFakeAnthropic, toolUse, VALID_KEY } from './fake-anthropic.mjs'
import { analystSeed, TENANT_ID, ZENDESK_ACCOUNT_ID } from './seed.mjs'
import { createApp, MAX_BODY_BYTES } from '../server/app.mjs'
import { NO_KEY_MESSAGE } from '../server/anthropicError.mjs'

const today = '2026-12-17'
const LINK_TOKEN_PATTERN = /trtlnk_/

// Starts the stand-ins and the app; `go` runs the test and closes everything.
async function withApp({ accounts = analystSeed({ today }), faults = [], token = VALID_TOKEN, anthropic, demo = false, anthropicKey = null, ...options }, go) {
  const fake = await startFakeTruto({ accounts, today, faults })
  const claude = anthropic ? await startFakeAnthropic(anthropic) : null
  const logs = []
  const bodies = []
  const app = createApp({
    config: {
      token,
      apiUrl: fake.url,
      tenantId: TENANT_ID,
      anthropicKey: claude ? VALID_KEY : anthropicKey,
      anthropicUrl: claude?.url,
      model: 'claude-opus-5-5',
      demo,
    },
    today: () => today,
    sleep: async () => {},
    log: (line) => logs.push(String(line)),
    ...options,
  })
  // A request as the app's own page sends it.
  const call = async (path, { method = 'GET', body, headers = {} } = {}) => {
    const init = { method, headers: { host: '127.0.0.1:5173', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers } }
    if (body !== undefined) init.body = typeof body === 'string' ? body : JSON.stringify(body)
    const res = await app.request(`http://127.0.0.1:5173${path}`, init)
    const text = await res.text()
    bodies.push(text)
    return { status: res.status, body: text ? JSON.parse(text) : null }
  }
  const ask = (body) => call('/api/ask', { method: 'POST', body })
  try {
    await go({ call, ask, fake, claude, logs, bodies })
  } finally {
    await fake.close()
    if (claude) await claude.close()
  }
}

const only = (...apps) => analystSeed({ today }).filter((a) => apps.includes(a.integration.name))
const empty = () => analystSeed({ today }).map((a) => ({ ...a, data: Object.fromEntries(Object.keys(a.data).map((k) => [k, []])) }))

describe('guards', () => {
  test('/api answers only for a local host name', async () => {
    await withApp({}, async ({ call }) => {
      const r = await call('/api/status', { headers: { host: 'analyst.example.com' } })
      assert.equal(r.status, 403)
      assert.equal(r.body.code, 'not_local')
      assert.equal((await call('/api/status', { headers: { host: 'localhost:3000' } })).status, 200)
    })
  })
  test('a POST that is not JSON is refused with 415', async () => {
    await withApp({}, async ({ call }) => {
      const r = await call('/api/ask', { method: 'POST', body: 'ready_made_id=revenue', headers: { 'content-type': 'application/x-www-form-urlencoded' } })
      assert.equal(r.status, 415)
      assert.equal(r.body.code, 'not_json')
    })
  })
  test('a POST from another origin is refused with 403', async () => {
    await withApp({}, async ({ call }) => {
      const r = await call('/api/ask', { method: 'POST', body: { ready_made_id: 'revenue' }, headers: { origin: 'https://evil.example' } })
      assert.equal(r.status, 403)
      assert.equal(r.body.code, 'not_local_origin')
      const ok = await call('/api/ask', { method: 'POST', body: { ready_made_id: 'revenue' }, headers: { origin: 'http://localhost:5173' } })
      assert.equal(ok.status, 200)
    })
  })
  test('a cross-site POST is refused with 403', async () => {
    await withApp({}, async ({ call }) => {
      const r = await call('/api/ask', { method: 'POST', body: { ready_made_id: 'revenue' }, headers: { 'sec-fetch-site': 'cross-site' } })
      assert.equal(r.status, 403)
      assert.equal(r.body.code, 'cross_site')
    })
  })
  test('a body over the limit is refused with 413', async () => {
    await withApp({}, async ({ call }) => {
      const r = await call('/api/ask', { method: 'POST', body: { question: 'x'.repeat(MAX_BODY_BYTES + 10) } })
      assert.equal(r.status, 413)
    })
  })
  test('bad questions are refused in plain words', async () => {
    await withApp({ anthropicKey: 'unused' }, async ({ ask }) => {
      assert.equal((await ask({ ready_made_id: 'nope' })).status, 400)
      assert.equal((await ask({ question: '   ' })).body.error, 'Type a question first.')
      assert.equal((await ask({ question: 'x'.repeat(1001) })).status, 400)
    })
  })
  test('an unknown /api path is 404', async () => {
    await withApp({}, async ({ call }) => {
      assert.equal((await call('/api/nope')).status, 404)
    })
  })
})

describe('connections and reading', () => {
  test('lists the three apps with what was read, and only ever GETs from the apps', async () => {
    await withApp({}, async ({ call, fake }) => {
      const r = await call('/api/connections')
      assert.equal(r.status, 200)
      const byApp = Object.fromEntries(r.body.connections.map((c) => [c.integration, c.account]))
      assert.equal(byApp.zendesk.counts['Zendesk tickets'], 300)
      assert.equal(byApp.hubspot.counts['HubSpot deals'], 40)
      assert.ok(byApp.stripe.read_at)
      // Reading again only on refresh.
      const before = fake.state.calls.length
      await call('/api/connections')
      assert.equal(fake.state.calls.filter((c) => c.path.startsWith('/proxy')).length, fake.state.calls.slice(0, before).filter((c) => c.path.startsWith('/proxy')).length)
      await call('/api/refresh', { method: 'POST', body: {} })
      assert.ok(fake.state.calls.length > before + 5)
      assert.ok(fake.state.calls.filter((c) => c.path.startsWith('/proxy')).every((c) => c.method === 'GET'))
    })
  })

  test('requests at the same time share one read of each app, fresh reads too', async () => {
    await withApp({}, async ({ call, ask, fake }) => {
      const proxyCalls = () => fake.state.calls.filter((c) => c.path.startsWith('/proxy')).length
      // One first read of the three apps, on its own.
      await call('/api/connections')
      const once = proxyCalls()
      assert.ok(once > 0)
      // Two refreshes at once (two tabs): one new read of each app.
      const both = await Promise.all([call('/api/refresh', { method: 'POST', body: {} }), call('/api/refresh', { method: 'POST', body: {} })])
      assert.deepEqual(both.map((r) => r.status), [200, 200])
      assert.equal(proxyCalls(), once * 2)
      // A question asked during a refresh waits for it and gets its data.
      const [, answer] = await Promise.all([call('/api/refresh', { method: 'POST', body: {} }), ask({ ready_made_id: 'revenue' })])
      assert.equal(answer.status, 200)
      assert.equal(proxyCalls(), once * 3)
    })
    // On a first load too: two requests, one set of reads.
    await withApp({}, async ({ call, ask, fake }) => {
      const [a, b] = await Promise.all([call('/api/connections'), ask({ ready_made_id: 'revenue' })])
      assert.equal(a.status, 200)
      assert.equal(b.status, 200)
      assert.equal(fake.state.calls.filter((c) => c.path.startsWith('/proxy')).length, 14)
    })
  })
  test('no app connected: the connections are empty and a question says to connect one', async () => {
    await withApp({ accounts: [] }, async ({ call, ask }) => {
      const r = await call('/api/connections')
      assert.ok(r.body.connections.every((c) => c.account === null))
      const a = await ask({ ready_made_id: 'revenue' })
      assert.equal(a.status, 409)
      assert.equal(a.body.code, 'not_connected')
      assert.match(a.body.error, /Connect HubSpot, Stripe or Zendesk/)
    })
  })

  test('one app only: its questions work, the others name the app to connect', async () => {
    await withApp({ accounts: only('stripe') }, async ({ ask }) => {
      const revenue = await ask({ ready_made_id: 'revenue' })
      assert.match(revenue.body.answer.text, /^Revenue so far this month is \$/)
      assert.equal((await ask({ ready_made_id: 'stuck-deals' })).body.answer.text, 'Connect HubSpot to answer this.')
      assert.equal((await ask({ ready_made_id: 'tickets-late-payment' })).body.answer.text, 'Connect Zendesk to answer this.')
    })
  })

  test('empty accounts: every ready-made question answers in plain words', async () => {
    await withApp({ accounts: empty() }, async ({ ask }) => {
      const texts = {}
      for (const id of ['revenue', 'stuck-deals', 'tickets-late-payment', 'churn', 'pipeline', 'top-tickets']) {
        const r = await ask({ ready_made_id: id })
        assert.equal(r.status, 200, id)
        texts[id] = r.body.answer.text
      }
      assert.equal(texts['stuck-deals'], 'No open deal has been in the same stage for more than 30 days.')
      assert.equal(texts.pipeline, 'There are no open deals.')
      assert.equal(texts.churn, 'No subscription was cancelled in the last 6 months.')
      assert.equal(texts['top-tickets'], 'No company opened a support ticket this quarter.')
      assert.match(texts['tickets-late-payment'], /not enough due invoices/)
    })
  })

  test('huge data: reads the first 5,000 records and says what it left out', async () => {
    const accounts = analystSeed({ today })
    const zendesk = accounts.find((a) => a.id === ZENDESK_ACCOUNT_ID)
    const base = zendesk.data.tickets
    zendesk.data = { ...zendesk.data, tickets: Array.from({ length: 20_000 }, (_, i) => ({ ...base[i % base.length], id: 100_000 + i })) }
    await withApp({ accounts }, async ({ call, ask }) => {
      const r = await call('/api/connections')
      const account = r.body.connections.find((c) => c.integration === 'zendesk').account
      assert.equal(account.counts['Zendesk tickets'], 5000)
      assert.deepEqual(account.truncated, ['Zendesk tickets'])
      const a = await ask({ ready_made_id: 'top-tickets' })
      assert.ok(a.body.answer.notes.includes('Only the first 5,000 Zendesk tickets were read, so the numbers leave the rest out.'))
    })
  })
})

describe('Truto errors in plain words', () => {
  test('a wrong Truto token', async () => {
    await withApp({ token: 'not-the-token' }, async ({ call, logs, bodies }) => {
      const r = await call('/api/connections')
      assert.equal(r.status, 502)
      assert.equal(r.body.code, 'truto_token')
      assert.ok(![...logs, ...bodies].some((t) => t.includes('not-the-token')))
    })
  })
  test('a plan limit (402) on the account list', async () => {
    await withApp({ faults: [{ path: '/integrated-account', status: 402, body: { statusCode: 402, message: 'Unified add-on required', truto_error_code: 'unified_add_on_required' } }] }, async ({ call }) => {
      const r = await call('/api/connections')
      assert.equal(r.body.code, 'plan_limit')
    })
  })
  test('Truto down (500)', async () => {
    await withApp({ faults: [{ path: '/integrated-account', status: 500, times: 5 }] }, async ({ call }) => {
      const r = await call('/api/connections')
      assert.equal(r.status, 502)
      assert.equal(r.body.code, 'truto_down')
      assert.equal(r.body.error, "Truto isn't answering right now. Try again in a minute.")
    })
  })
  test('one app busy (429 that does not clear): the others still answer, and the app shows why', async () => {
    await withApp({ faults: [{ path: '/proxy/tickets', status: 429, remote: true, times: Infinity }] }, async ({ call, ask }) => {
      const r = await call('/api/connections')
      const zendesk = r.body.connections.find((c) => c.integration === 'zendesk').account
      assert.equal(zendesk.error.code, 'app_busy')
      assert.equal(zendesk.error.error, 'Zendesk is getting too many calls right now. Wait a minute, then try again.')
      const a = await ask({ ready_made_id: 'top-tickets' })
      assert.equal(a.body.answer.text, 'Connect Zendesk to answer this.')
      assert.ok(a.body.answer.notes.some((n) => n.startsWith("Zendesk couldn't be read, so it is left out.")))
      assert.match((await ask({ ready_made_id: 'revenue' })).body.answer.text, /^Revenue/)
    })
  })
  test('an app that signed the app out (its own 401)', async () => {
    await withApp({ faults: [{ path: '/proxy/deals', status: 401, remote: true, times: Infinity }] }, async ({ call }) => {
      const r = await call('/api/connections')
      const hubspot = r.body.connections.find((c) => c.integration === 'hubspot').account
      assert.equal(hubspot.error.error, 'HubSpot signed this app out. Reconnect it on the Connections page, then try again.')
    })
  })
})

describe('free questions', () => {
  test('without an Anthropic key they are off, in plain words', async () => {
    await withApp({}, async ({ ask, call }) => {
      assert.equal((await call('/api/status')).body.free_questions, false)
      const r = await ask({ question: 'How is revenue?' })
      assert.equal(r.status, 409)
      assert.equal(r.body.error, NO_KEY_MESSAGE)
    })
  })
  test('in the demo they are off, and the ready-made ones work', async () => {
    await withApp({ demo: true, anthropicKey: 'ignored-in-demo' }, async ({ ask, call }) => {
      const status = (await call('/api/status')).body
      assert.deepEqual([status.demo, status.free_questions], [true, false])
      const r = await ask({ question: 'How is revenue?' })
      assert.equal(r.body.code, 'demo')
      assert.match(r.body.error, /^Free questions are off in the demo/)
      assert.equal((await ask({ ready_made_id: 'churn' })).status, 200)
      assert.equal((await call('/api/link-token', { method: 'POST', body: {} })).status, 409)
    })
  })
  test('Claude answers; neither Claude, a page nor the log ever gets the Truto token or a link token', async () => {
    const anthropic = {
      script: [
        [toolUse('query', { table: 'charges', filters: [{ column: 'status', op: 'eq', value: 'succeeded' }], metrics: [{ op: 'sum', column: 'net_amount', as: 'revenue' }] })],
        [toolUse('answer', { text: 'That is all revenue.', chart: { type: 'number', result_id: 'r1', y: 'revenue' } })],
      ],
    }
    await withApp({ anthropic }, async ({ ask, call, claude, logs, bodies, fake }) => {
      const link = await call('/api/link-token', { method: 'POST', body: {} })
      assert.match(link.body.link_token, LINK_TOKEN_PATTERN)
      const r = await ask({ question: 'How much revenue in all?' })
      assert.equal(r.status, 200)
      assert.equal(r.body.answer.chart.type, 'number')
      assert.equal(r.body.answer.question, 'How much revenue in all?')
      for (const req of claude.state.requests) {
        assert.ok(!req.raw.includes(VALID_TOKEN))
        assert.ok(!LINK_TOKEN_PATTERN.test(req.raw))
        for (const account of fake.state.accounts) assert.ok(!req.raw.includes(account.id))
      }
      for (const text of [...logs, ...bodies.filter((b) => !b.includes('link_token'))]) {
        assert.ok(!text.includes(VALID_TOKEN), text)
        assert.ok(!text.includes(VALID_KEY), text)
        assert.ok(!LINK_TOKEN_PATTERN.test(text), text)
      }
    })
  })
  test('a slow Claude stops at the time limit with a plain sentence', async () => {
    await withApp({ anthropic: { script: [], faults: [{ delay: 2000, times: 5 }] }, questionTimeoutMs: 300, requestTimeoutMs: 150 }, async ({ ask }) => {
      const r = await ask({ question: 'How is revenue?' })
      assert.equal(r.status, 504)
      assert.equal(r.body.error, 'Claude took too long to answer. Ask again, or ask a simpler question.')
    })
  })
  test('an Anthropic error becomes plain words', async () => {
    await withApp({ anthropic: { script: [], faults: [{ status: 529, type: 'overloaded_error', times: 5 }] } }, async ({ ask }) => {
      const r = await ask({ question: 'How is revenue?' })
      assert.equal(r.status, 502)
      assert.equal(r.body.code, 'anthropic_down')
    })
  })
})

describe('link tokens', () => {
  test('a new connection, a reconnect, and refusals', async () => {
    await withApp({}, async ({ call, fake }) => {
      assert.match((await call('/api/link-token', { method: 'POST', body: {} })).body.link_token, LINK_TOKEN_PATTERN)
      const again = await call('/api/link-token', { method: 'POST', body: { integrated_account_id: ZENDESK_ACCOUNT_ID } })
      assert.match(again.body.link_token, LINK_TOKEN_PATTERN)
      const sent = fake.state.calls.filter((c) => c.path === '/link-token').map((c) => c.body)
      assert.deepEqual(sent, [{ tenant_id: TENANT_ID }, { integrated_account_id: ZENDESK_ACCOUNT_ID }])
      assert.equal((await call('/api/link-token', { method: 'POST', body: { integrated_account_id: 5 } })).status, 400)
      assert.equal((await call('/api/link-token', { method: 'POST', body: { integrated_account_id: 'someone-elses' } })).status, 404)
    })
  })
})
