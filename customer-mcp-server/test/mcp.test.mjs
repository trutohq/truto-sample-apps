import { test, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import { startStandIn, sampleData, SAMPLE_ACCOUNT_ID } from '../stand-in/truto.mjs'
import { createTrutoClient } from '../src/truto.mjs'
import { createMcpServer, deleteMcpServer, tryMcpServer, clientSetup, main } from '../src/mcp.mjs'

let standIn
let truto
let env
let clock

beforeEach(async () => {
  await standIn?.close()
  clock = Date.now()
  standIn = await startStandIn({ accounts: [{ id: SAMPLE_ACCOUNT_ID, unified: true, data: sampleData() }], now: () => clock })
  truto = createTrutoClient({ token: standIn.token, apiUrl: standIn.url })
  env = { TRUTO_API_URL: standIn.url, TRUTO_API_TOKEN: standIn.token, TRUTO_INTEGRATED_ACCOUNT_ID: SAMPLE_ACCOUNT_ID }
})
after(() => standIn?.close())

test('creates a read-only MCP server that expires', async () => {
  clock = Date.parse('2026-12-13T10:00:00Z')
  const server = await createMcpServer({ truto, accountId: SAMPLE_ACCOUNT_ID, expiresInMinutes: 30, now: clock })
  const call = standIn.state.calls.find((c) => c.method === 'POST')
  assert.deepEqual(call.body.config, { methods: ['read'] })
  assert.equal(call.body.expires_at, '2026-12-13T10:30:00.000Z')
  assert.deepEqual(Object.keys(server).sort(), ['expires_at', 'id', 'url'], 'the raw token is dropped')
})

test('an MCP client lists only read tools and calls one', async () => {
  const server = await createMcpServer({ truto, accountId: SAMPLE_ACCOUNT_ID })
  const tried = await tryMcpServer(server.url)
  assert.deepEqual(tried.tools, ['list_all_crm_contacts', 'get_single_crm_contact_by_id'])
  assert.equal(tried.preview.tool, 'list_all_crm_contacts')
  assert.equal(JSON.parse(tried.preview.text).result.length, 3)
})

test('after delete, the URL stops working', async () => {
  const server = await createMcpServer({ truto, accountId: SAMPLE_ACCOUNT_ID })
  await deleteMcpServer({ truto, accountId: SAMPLE_ACCOUNT_ID, id: server.id })
  await assert.rejects(tryMcpServer(server.url))
})

test('the URL is printed only inside the client setup', async () => {
  const lines = []
  await main([], env, (line) => lines.push(line))
  const url = `${standIn.url}/mcp/${standIn.state.mcpServers[0].token}`
  const setup = clientSetup(url)
  const withUrl = lines.filter((l) => l.includes(standIn.state.mcpServers[0].token))
  assert.equal(withUrl.length, 2)
  assert.ok(withUrl[0].includes(setup.claudeCode))
  assert.ok(withUrl[1].includes(setup.cursor))
})

test('--delete removes the server', async () => {
  const { id } = await main([], env, () => {})
  await main(['--delete', id], env, () => {})
  assert.equal(standIn.state.mcpServers.length, 0)
})

// The stand-in must refuse what the real API refuses.
test('stand-in: an expired or unknown MCP URL answers 404', async () => {
  const expired = await createMcpServer({ truto, accountId: SAMPLE_ACCOUNT_ID, expiresInMinutes: 5, now: clock })
  clock += 6 * 60_000
  const answer = await fetch(expired.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })
  assert.equal(answer.status, 404)
  assert.equal((await answer.json()).message, 'MCP Token not found or expired.')
})

test('stand-in: caps MCP servers per account and refuses a nameless one', async () => {
  for (let i = 0; i < 3; i++) await createMcpServer({ truto, accountId: SAMPLE_ACCOUNT_ID })
  const fourth = await createMcpServer({ truto, accountId: SAMPLE_ACCOUNT_ID }).catch((e) => e)
  assert.equal(fourth.status, 400)
  assert.match(fourth.body.message, /Maximum of 3 tokens/)
  const nameless = await truto.post(`/integrated-account/${SAMPLE_ACCOUNT_ID}/mcp`, { config: {} }).catch((e) => e)
  assert.equal(nameless.status, 400)
})

test('stand-in: refuses a wrong API token and an unknown account', async () => {
  const wrong = createTrutoClient({ token: 'wrong', apiUrl: standIn.url })
  assert.equal((await createMcpServer({ truto: wrong, accountId: SAMPLE_ACCOUNT_ID }).catch((e) => e)).status, 401)
  assert.equal((await createMcpServer({ truto, accountId: 'nope' }).catch((e) => e)).status, 404)
  assert.equal((await deleteMcpServer({ truto, accountId: SAMPLE_ACCOUNT_ID, id: 'nope' }).catch((e) => e)).status, 404)
})

test('stand-in: refuses an expiry 60 seconds or less ahead, or not a date', async () => {
  const soon = await createMcpServer({ truto, accountId: SAMPLE_ACCOUNT_ID, expiresInMinutes: 0.5, now: clock }).catch((e) => e)
  assert.equal(soon.status, 400)
  assert.equal(soon.body.message, 'expires_at should be more than 60 seconds and must be a valid future date')
  const garbled = await truto.post(`/integrated-account/${SAMPLE_ACCOUNT_ID}/mcp`, { name: 'x', expires_at: 'tomorrow' }).catch((e) => e)
  assert.equal(garbled.status, 400)
  assert.match(garbled.body.message, /^Invalid expires_at format/)
})

test('an expiry under 2 minutes is refused before any call', async () => {
  await assert.rejects(main([], { ...env, MCP_EXPIRES_IN_MINUTES: '0.5' }, () => {}), /2 or more/)
  await assert.rejects(main([], { ...env, MCP_EXPIRES_IN_MINUTES: 'soon' }, () => {}), /2 or more/)
  assert.equal(standIn.state.calls.length, 0)
})
