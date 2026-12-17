// `npm run demo` works with no account and no key, and calls only its two
// local stand-ins: never a real Truto or Anthropic, whatever the environment says.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { after, before, test } from 'node:test'
import { startDemo } from '../scripts/demo.mjs'
import { DEMO_KEY } from './fake-anthropic.mjs'
import { writesTo } from './helpers.mjs'

const saved = {}
const ENV = {
  ANTHROPIC_API_KEY: 'sk-ant-from-the-environment',
  ANTHROPIC_AUTH_TOKEN: 'token-from-the-environment',
  TRUTO_API_TOKEN: 'truto-token-from-the-environment',
}
let stray
let strayHits = 0
let demo
let apiPort

async function freePort() {
  const s = createServer()
  await new Promise((resolve) => s.listen(0, '127.0.0.1', resolve))
  const { port } = s.address()
  await new Promise((resolve) => s.close(resolve))
  return port
}

before(async () => {
  // A stand-in where the environment points Anthropic and Truto: it must get no call.
  stray = createServer((req, res) => {
    strayHits++
    res.writeHead(500).end()
  })
  await new Promise((resolve) => stray.listen(0, '127.0.0.1', resolve))
  const strayUrl = `http://127.0.0.1:${stray.address().port}`
  Object.assign(ENV, { ANTHROPIC_BASE_URL: strayUrl, TRUTO_API_URL: strayUrl })
  for (const [k, v] of Object.entries(ENV)) {
    saved[k] = process.env[k]
    process.env[k] = v
  }
  apiPort = await freePort()
  demo = await startDemo({ port: await freePort(), apiPort })
})

after(async () => {
  await demo?.close()
  await new Promise((resolve) => stray.close(resolve))
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})

const call = async (method, path, body) => {
  const r = await fetch(`http://127.0.0.1:${apiPort}${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: r.status, json: await r.json() }
}

test('the demo: meetings, a summary and an applied change, all against the stand-ins', async () => {
  const accounts = await call('GET', '/api/accounts')
  assert.equal(accounts.json.demo, true)
  assert.equal(accounts.json.aiReady, true)

  const meetings = await call('GET', '/api/meetings')
  assert.deepEqual(meetings.json.problems, [])
  const acme = meetings.json.meetings.find((m) => m.title === 'Acme Logistics pricing call')
  assert.ok(acme.deal)

  const { json: list } = await call('GET', '/api/demo/transcripts')
  const text = list.transcripts.find((t) => t.id === 'acme-pricing').text
  await call('PUT', `/api/meetings/${acme.id}/transcript`, { text, source: 'demo' })
  const summary = await call('POST', `/api/meetings/${acme.id}/summary`)
  assert.equal(summary.status, 200)
  assert.ok(summary.json.proposal.changes.length >= 4)

  const applied = await call('POST', `/api/meetings/${acme.id}/apply`, { changeIds: ['amount'] })
  assert.deepEqual(applied.json.results, [{ id: 'amount', ok: true }])

  // Claude's stand-in got only the demo key; nothing reached the environment's addresses.
  assert.ok(demo.claude.state.calls.length > 0)
  assert.ok(demo.claude.state.calls.every((c) => c.key === DEMO_KEY))
  assert.equal(strayHits, 0)
  // The one write went to Truto's stand-in, with only the ticked field.
  const writes = writesTo(demo.fake)
  assert.equal(writes.length, 1)
  assert.deepEqual(Object.keys(writes[0].body.properties), ['amount'])
})
