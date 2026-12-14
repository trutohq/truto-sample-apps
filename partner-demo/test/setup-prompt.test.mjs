// SETUP.md is the prompt that rebuilds this app. These tests keep it true to
// the code: every Truto call the app makes, with every query key it sends and
// the route that makes it, is named in it. They keep it safe to share: no
// token, MCP URL, account id or real address. And they check the page that
// shows it.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { createApp } from '../src/server.mjs'
import { esc } from '../src/views.mjs'

const SETUP = await readFile(new URL('../SETUP.md', import.meta.url), 'utf8')
const SECRET = 'webhook-secret'
const NOW = Date.parse('2026-12-10T00:00:00Z')
let fake, dir, app

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'partner-demo-setup-'))
  fake = await startFakeTruto({ now: () => NOW })
  app = createApp({
    config: { token: VALID_TOKEN, apiUrl: fake.url, tenantId: 'northwind-dental', webhookSecret: SECRET, dataFile: join(dir, 'accounts.json') },
    now: () => NOW,
    sleep: async () => {},
    log: () => {},
  })
})
after(async () => {
  await fake.close()
  await rm(dir, { recursive: true, force: true })
})

// A path segment with a digit in it is an id: /integrated-account/1ba1…/mcp is /integrated-account/{id}/mcp.
const shape = (path) =>
  path
    .split('/')
    .map((s) => (/\d/.test(s) ? '{id}' : s))
    .join('/')
const callKey = (method, path) => `${method} ${path.replace(/\{[^}]+\}/g, '{id}')}`

// SETUP.md's call table: each Truto call, and the app routes its "Made by" cell names.
function callTable(text) {
  const section = text.match(/^## 5\. Every Truto call\n[\s\S]*?(?=^## )/m)
  assert.ok(section, 'SETUP.md has its "## 5. Every Truto call" section')
  const table = new Map()
  for (const [, method, path, madeBy] of section[0].matchAll(/^\| `(GET|POST|PUT|PATCH|DELETE) (\/[^`\s]*)` \| ([^|]*) \|/gm)) {
    table.set(callKey(method, path), new Set([...madeBy.matchAll(/`(GET|POST|PUT|PATCH|DELETE) (\/[^`]*)`/g)].map(([, m, p]) => `${m} ${p}`)))
  }
  return table
}

// Every route the app has, and how to drive it so it makes every Truto call it can.
// The value is the route as SETUP.md's "Made by" cell names it.
const DRIVE = {
  'GET /connect.js': () => app.request('/connect.js'),
  'GET /setup': () => app.request('/setup'),
  'GET /setup.js': () => app.request('/setup.js'),
  'GET /SETUP.md': () => app.request('/SETUP.md'),
  'GET /': () => app.request('/'),
  'POST /api/link-token': () => app.request('/api/link-token', { method: 'POST' }),
  'GET /customers': async () => assert.equal((await app.request('/customers')).status, 200),
  'GET /agent': () => app.request('/agent'),
  'POST /api/mcp': async () => assert.equal((await app.request('/api/mcp', { method: 'POST' })).status, 200),
  'POST /api/mcp/delete': async () => assert.equal((await app.request('/api/mcp/delete', { method: 'POST' })).status, 200),
  'POST /webhooks/truto': () => {
    const body = JSON.stringify({ id: 'e1', event: 'integrated_account:active', payload: { id: 'a1', tenant_id: 'northwind-dental' } })
    const v = createHmac('sha256', SECRET).update(body).digest('base64url')
    return app.request('/webhooks/truto', { method: 'POST', body, headers: { 'X-Truto-Signature': `format=sha256,v=${v}` } })
  },
}

test('SETUP.md names every Truto call the app makes, the route that makes it, and every query key it sends', async () => {
  const routes = [...new Set(app.routes.map((r) => `${r.method} ${r.path}`))]
  // A new route fails here until it is driven, so its calls are checked too.
  assert.deepEqual(routes.filter((r) => !DRIVE[r]), [], 'routes this test does not drive')
  assert.deepEqual(Object.keys(DRIVE).filter((r) => !routes.includes(r)), [], 'drivers for routes the app no longer has')

  const made = new Map()
  for (const route of routes) {
    const from = fake.state.calls.length
    await DRIVE[route]()
    for (const call of fake.state.calls.slice(from)) {
      const key = `${call.method} ${shape(call.path)}`
      const entry = made.get(key) || { routes: new Set(), query: new Set() }
      entry.routes.add(route)
      for (const k of Object.keys(call.query)) entry.query.add(k)
      made.set(key, entry)
    }
  }
  assert.ok(made.size >= 8, `the app made its Truto calls (${[...made.keys()].join(', ')})`)

  const table = callTable(SETUP)
  assert.deepEqual([...made.keys()].filter((call) => !table.has(call)), [], 'Truto calls SETUP.md\'s table does not name')
  const unnamedRoutes = [...made].flatMap(([call, { routes: by }]) => [...by].filter((r) => !table.get(call)?.has(r)).map((r) => `${call} made by ${r}`))
  assert.deepEqual(unnamedRoutes, [], 'routes SETUP.md does not name as making the call')
  const keys = new Set([...made.values()].flatMap(({ query }) => [...query]))
  assert.deepEqual([...keys].filter((k) => !SETUP.includes(`\`${k}`)), [], 'query keys SETUP.md does not name')
})

// The email addresses SETUP.md may hold: the reserved example domains, and Truto's support address.
const EXAMPLE_DOMAIN = /(^|\.)example\.(com|org|net)$/i
const ALLOWED_EMAILS = new Set(['support@truto.one'])

function secretsIn(text) {
  const found = []
  for (const [address, domain] of text.matchAll(/[A-Za-z0-9._%+-]+@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})\b/g)) {
    if (!EXAMPLE_DOMAIN.test(domain) && !ALLOWED_EMAILS.has(address.toLowerCase())) found.push(`email ${address}`)
  }
  const patterns = {
    'MCP token': /trtmcp_[A-Za-z0-9_]{8,}/g,
    'link token': /trtlnk_[A-Za-z0-9_]{8,}/g,
    'id (uuid)': /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
    'MCP URL': /https?:\/\/[^\s)`'"]*\/mcp\/[A-Za-z0-9_-]{8,}/g,
    'API key': /\b(sk|pk|rk)[-_](live|test)?[-_]?[A-Za-z0-9]{16,}/g,
    'Bearer value': /Bearer\s+(?!<)[A-Za-z0-9._-]{16,}/g,
    'long hex secret': /\b[0-9a-f]{32,}\b/gi,
  }
  for (const [name, re] of Object.entries(patterns)) for (const [match] of text.matchAll(re)) found.push(`${name} ${match}`)
  return found
}

test('SETUP.md holds no token, MCP URL, account id or real address, only placeholders', () => {
  assert.deepEqual(secretsIn(SETUP), [])
  for (const placeholder of ['<YOUR_TRUTO_API_KEY>', '<YOUR_TENANT_ID>', '<YOUR_COMPANY>']) assert.ok(SETUP.includes(placeholder), placeholder)
})

test('the scan finds what it looks for', () => {
  const planted = [
    'pat@northwind-dental.com',
    `trtmcp_production_${'0'.repeat(20)}`,
    'trtlnk_abcdefgh1234',
    '1ba1f401-7183-47c5-9e39-e8e257e3c795',
    'https://api.truto.one/mcp/abcdefgh12345678',
    `Bearer ${'a'.repeat(24)}`,
  ]
  for (const value of planted) assert.equal(secretsIn(`x ${value} x`).length, 1, value)
  assert.deepEqual(secretsIn('pat@clinic.example.com, a@example.org, b@example.net, support@truto.one, Bearer <YOUR_TRUTO_API_KEY>, @truto/truto-link-sdk@1.3.6'), [])
})

test('the setup page shows the prompt, with its script, Copy and Download', async () => {
  const res = await app.request('/setup')
  const html = await res.text()
  assert.equal(res.status, 200)
  assert.ok(html.includes('<script type="module" src="/setup.js"></script>'))
  assert.match(html, /<a href="\/setup" aria-current="page">Make this for yourself<\/a>/)
  assert.match(html, /<button type="button" id="copy-prompt" hidden>Copy prompt<\/button>/)
  assert.match(html, /<a class="button" href="\/SETUP.md" download="SETUP.md">Download SETUP.md<\/a>/)
  assert.ok(html.includes('Paste this prompt into your coding agent in an empty folder, with your Truto API key ready.'))
  // Every section of SETUP.md is a heading on the page.
  for (const line of SETUP.split('\n').filter((l) => l.startsWith('## '))) assert.ok(html.includes(`<h2>${esc(line.slice(3))}</h2>`), line)
  // The copy-by-hand box holds the whole prompt, escaped.
  const box = html.match(/<textarea id="setup-prompt" readonly>([\s\S]*?)<\/textarea>/)[1]
  const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  assert.equal(unescape(box), SETUP)

  const js = await app.request('/setup.js')
  assert.equal(js.status, 200)
  assert.equal(js.headers.get('content-type'), 'text/javascript; charset=utf-8')
  assert.equal(await js.text(), await readFile(new URL('../public/setup.js', import.meta.url), 'utf8'))

  const md = await app.request('/SETUP.md')
  assert.equal(md.status, 200)
  assert.equal(md.headers.get('content-disposition'), 'attachment; filename="SETUP.md"')
  assert.equal(await md.text(), SETUP)
})

// Stand-ins for the page's elements: just what wireCopy touches.
function fakePage() {
  const el = (props = {}) => {
    const handlers = {}
    return {
      hidden: true,
      textContent: '',
      value: '',
      calls: [],
      addEventListener: (name, fn) => (handlers[name] = fn),
      fire: (name) => handlers[name](),
      focus() { this.calls.push('focus') },
      select() { this.calls.push('select') },
      ...props,
    }
  }
  return { button: el({ textContent: 'Copy prompt' }), fallback: el(), box: el({ value: SETUP }), keys: el() }
}

test('Copy prompt writes the whole prompt to the clipboard and says Copied', async () => {
  const { wireCopy } = await import('../public/setup.js')
  const page = fakePage()
  const written = []
  const copy = wireCopy(page, { clipboard: { writeText: async (t) => void written.push(t) }, platform: 'Linux x86_64' })
  assert.equal(page.button.hidden, false)
  assert.equal(page.keys.textContent, 'Ctrl C')
  await copy()
  assert.deepEqual(written, [SETUP])
  assert.equal(page.button.textContent, 'Copied')
  assert.equal(page.fallback.hidden, true)
  assert.deepEqual(page.box.calls, [])
})

test('when the browser blocks the clipboard, the prompt shows selected with the keys to press', async () => {
  const { wireCopy } = await import('../public/setup.js')
  const page = fakePage()
  const blocked = Object.assign(new Error('Write permission denied.'), { name: 'NotAllowedError' })
  const copy = wireCopy(page, { clipboard: { writeText: async () => { throw blocked } }, platform: 'MacIntel' })
  assert.equal(page.keys.textContent, '⌘ C')
  await copy()
  assert.equal(page.fallback.hidden, false)
  assert.deepEqual(page.box.calls, ['focus', 'select'])
  assert.equal(page.button.textContent, 'Copy prompt')
  // Focusing the box again selects it all again.
  page.box.fire('focus')
  assert.deepEqual(page.box.calls, ['focus', 'select', 'select'])
})

test('the setup page shows raw HTML in the prompt as text', async () => {
  const { renderSetup } = await import('../src/setup.mjs')
  const html = renderSetup('Hi <script>alert(1)</script>\n\n<img src=x onerror=alert(1)>')
  assert.doesNotMatch(html, /<script|<img/)
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  // The page itself has no script but its own.
  const page = await (await app.request('/setup')).text()
  assert.deepEqual(page.match(/<script[^>]*>/g), ['<script type="module" src="/setup.js">'])
})
