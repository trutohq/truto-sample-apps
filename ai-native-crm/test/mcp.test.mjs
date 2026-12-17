// The read-only MCP server, through the MCP SDK's own client.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { NOT_LOADED } from '../server/mcp.mjs'
import { startApp } from './helpers.mjs'

// A client whose requests go straight to the app, as from this computer.
async function connect(app) {
  const fetchImpl = (url, init) => {
    const headers = new Headers(init?.headers)
    headers.set('host', '127.0.0.1:3000')
    return app.request(new URL(url).pathname, { ...init, headers })
  }
  const client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:3000/mcp'), { fetch: fetchImpl }))
  return client
}
const answer = (result) => {
  const text = result.content[0].text
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

describe('the MCP server', () => {
  test('three read-only tools', async () => {
    const t = await startApp()
    try {
      const client = await connect(t.app)
      const { tools } = await client.listTools()
      assert.deepEqual(tools.map((x) => x.name).sort(), ['deal_status', 'find_person', 'follow_ups_today'])
      assert.ok(tools.every((x) => x.annotations.readOnlyHint === true))
      await client.close()
    } finally {
      await t.close()
    }
  })

  test('before a Refresh it says so, and calls nobody', async () => {
    const t = await startApp()
    try {
      const client = await connect(t.app)
      const result = await client.callTool({ name: 'follow_ups_today', arguments: {} })
      assert.equal(answer(result), NOT_LOADED)
      assert.equal(t.truto.state.calls.length, 0)
      await client.close()
    } finally {
      await t.close()
    }
  })

  test('who to follow up with today: meetings today, replies owed, deals going cold', async () => {
    const t = await startApp()
    try {
      await t.call('POST', '/api/refresh')
      const callsBefore = t.truto.state.calls.length
      const client = await connect(t.app)
      const { follow_ups } = answer(await client.callTool({ name: 'follow_ups_today', arguments: {} }))
      assert.match(follow_ups[0].why, /^You meet today: Coffee with Rosa\.$/)
      assert.ok(follow_ups.some((f) => /has no reply yet/.test(f.why)))
      assert.ok(follow_ups.some((f) => /Deal "Granite Legal: renewal" .* quiet for 24 days/.test(f.why)))
      const deals = answer(await client.callTool({ name: 'deal_status', arguments: { name: 'cobalt' } }))
      assert.equal(deals.deals[0].days_quiet, 5)
      const people = answer(await client.callTool({ name: 'find_person', arguments: { query: 'Riverstone' } }))
      assert.ok(people.people.some((p) => p.email === 'peter@riverstonebank.com' && p.in_hubspot === false))
      assert.equal(t.truto.state.calls.length, callsBefore, 'the tools never call Truto')
      await client.close()
    } finally {
      await t.close()
    }
  })

  test('two clients at once get their own answers (no shared session)', async () => {
    const t = await startApp()
    try {
      await t.call('POST', '/api/refresh')
      const [a, b] = await Promise.all([connect(t.app), connect(t.app)])
      const [ra, rb] = await Promise.all([
        a.callTool({ name: 'find_person', arguments: { query: 'lena@quillhq.com' } }),
        b.callTool({ name: 'deal_status', arguments: {} }),
      ])
      assert.equal(answer(ra).people[0].name, 'Lena Fischer')
      assert.ok(answer(rb).deals.length > 5)
      await Promise.all([a.close(), b.close()])
    } finally {
      await t.close()
    }
  })

  test('GET and DELETE answer 405: send MCP requests with POST', async () => {
    const t = await startApp()
    try {
      for (const method of ['GET', 'DELETE']) {
        const r = await t.call(method, '/mcp')
        assert.equal(r.status, 405)
        assert.equal(r.headers.get('allow'), 'POST')
      }
    } finally {
      await t.close()
    }
  })
})
