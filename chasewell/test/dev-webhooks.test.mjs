// `npm run dev` with a tunnel: Truto's webhooks must reach /webhooks/truto.
// The page server (Vite) refuses requests for other host names, a tunnel's
// included, so the README says to tunnel the app server's port. These tests
// run both servers as `npm run dev` does and send a signed webhook the way a
// tunnel passes it on (with the tunnel's Host header).
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { request } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startDev } from '../scripts/serve.mjs'

const SECRET = 'dev-webhook-secret'
const TUNNEL_HOST = 'random-words-here.trycloudflare.com'
let servers, dir, pagePort, apiPort

const freePort = () =>
  new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => resolve(port))
    })
  })

// A raw HTTP request, so the Host header is the tunnel's, as a tunnel sends it.
const send = (port, path, { method = 'GET', body, headers = {} } = {}) =>
  new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers: { Host: TUNNEL_HOST, ...headers } }, (res) => {
      let text = ''
      res.on('data', (c) => (text += c))
      res.on('end', () => resolve({ status: res.statusCode, text }))
    })
    req.on('error', reject)
    req.end(body)
  })

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'chasewell-dev-'))
  ;[pagePort, apiPort] = [await freePort(), await freePort()]
  const quiet = console.log
  console.log = () => {}
  try {
    servers = await startDev({
      label: 'test',
      port: pagePort,
      apiPort,
      config: { token: 'unused', apiUrl: 'http://127.0.0.1:9', tenantId: 'northwind-dental', businessName: 'Northwind Dental', webhookSecret: SECRET, dataFile: join(dir, 'a.json') },
    })
  } finally {
    console.log = quiet
  }
})
after(async () => {
  await servers?.close()
  await rm(dir, { recursive: true, force: true })
})

describe('webhooks through a tunnel with npm run dev', () => {
  const event = { id: 'evt-1', event: 'integrated_account:active', payload: { id: 'acc-1', tenant_id: 'northwind-dental', integration: { name: 'hubspot' } }, environment_id: 'e', created_at: 'now', webhook_id: 'w' }
  const body = JSON.stringify(event)
  const signature = `format=sha256,v=${createHmac('sha256', SECRET).update(body).digest('base64url')}`
  const post = (port) => send(port, '/webhooks/truto', { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-Truto-Signature': signature } })

  test('the page server refuses the tunnel\'s host name, so tunnelling its port loses every webhook', async () => {
    const { status, text } = await post(pagePort)
    assert.equal(status, 403)
    assert.match(text, /Blocked request\. This host .* is not allowed/)
  })

  test('the app server takes the webhook through the tunnel\'s host name', async () => {
    const { status, text } = await post(apiPort)
    assert.equal(status, 200)
    assert.deepEqual(JSON.parse(text), { result: 'active' })
  })

  test('through the tunnel, the app server refuses every /api route: no MCP URLs, no customers', async () => {
    for (const [method, path] of [
      ['POST', '/api/mcp'],
      ['GET', '/api/collections'],
      ['GET', '/api/accounts'],
      ['POST', '/api/link-token'],
      ['GET', '/api/under-the-hood'],
    ]) {
      const { status, text } = await send(apiPort, path, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'POST' ? '{}' : undefined })
      assert.equal(status, 403, `${method} ${path}`)
      assert.equal(JSON.parse(text).code, 'not_local')
    }
  })

  test('a request line that names localhost does not get past the check: the Host header decides', async () => {
    // `GET http://localhost/api/collections HTTP/1.1` with the tunnel's Host header.
    for (const path of [`http://localhost:${apiPort}/api/collections`, 'http://127.0.0.1/api/mcp']) {
      const { status, text } = await send(apiPort, path, { method: path.endsWith('mcp') ? 'POST' : 'GET', body: path.endsWith('mcp') ? '{}' : undefined })
      assert.equal(status, 403, path)
      assert.equal(JSON.parse(text).code, 'not_local')
    }
  })

  test('on this computer, the pages still reach /api, directly and through the page server', async () => {
    for (const [port, host] of [
      [apiPort, `127.0.0.1:${apiPort}`],
      [apiPort, `localhost:${apiPort}`],
      [pagePort, `127.0.0.1:${pagePort}`],
    ]) {
      const { status, text } = await send(port, '/api/under-the-hood', { headers: { Host: host } })
      assert.equal(status, 200, host)
      assert.ok(Array.isArray(JSON.parse(text).requests))
    }
  })

  test('the README tells you to tunnel the app server\'s port, which npm run dev uses by default', async () => {
    const serve = await readFile(new URL('../scripts/serve.mjs', import.meta.url), 'utf8')
    const defaultApiPort = serve.match(/apiPort = (\d+)/)[1]
    const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8')
    const step = readme.split('\n').find((line) => /^4\. .*tunnel/.test(line))
    assert.ok(step.includes(`cloudflared tunnel --url http://127.0.0.1:${defaultApiPort}`), step)
    assert.ok(!step.includes('--url http://127.0.0.1:3000'), step)
  })
})
