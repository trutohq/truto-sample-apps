import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startFakeTruto, sampleAccounts, VALID_TOKEN } from './fake-truto.mjs'
import { main as connect } from '../scripts/connect.mjs'
import { main as accounts } from '../scripts/accounts.mjs'
import { main as proxyDemo, pickListResources } from '../scripts/proxy-demo.mjs'
import { main as createMcp } from '../scripts/create-mcp.mjs'
import { main as checkMcp } from '../scripts/check-mcp.mjs'
import { main as cleanup } from '../scripts/cleanup.mjs'
import { DEMO_SERVER_NAME } from '../src/demo.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))

let fake, dir, lines, deps
async function start(options) {
  if (fake) await fake.close()
  fake = await startFakeTruto(options)
  deps = {
    env: { TRUTO_API_TOKEN: VALID_TOKEN, TRUTO_API_URL: fake.url, MCP_SERVERS_FILE: join(dir, '.mcp-servers.json') },
    log: (line) => lines.push(line),
  }
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'partner-demo-'))
})
beforeEach(async () => {
  lines = []
  await rm(join(dir, '.mcp-servers.json'), { force: true })
  await start()
})
after(async () => {
  await fake.close()
  await rm(dir, { recursive: true, force: true })
})

const printed = () => lines.join('\n')
const callsTo = (method, path) => fake.state.calls.filter((c) => c.method === method && c.path === path)

describe('settings', () => {
  test('stops with a plain message when the API token is missing', async () => {
    await assert.rejects(connect({ ...deps, env: { TRUTO_API_URL: fake.url } }), /TRUTO_API_TOKEN is not set/)
    assert.equal(fake.state.calls.length, 0)
  })

  test('a wrong token gets the API\'s 401, with its message', async () => {
    await assert.rejects(connect({ ...deps, env: { ...deps.env, TRUTO_API_TOKEN: 'wrong' } }), /Truto answered 401 to POST \/link-token: Unauthorized/)
  })
})

describe('connect', () => {
  test('makes a link token for the tenant and prints the connect page link', async () => {
    const link = await connect(deps)
    const [call] = callsTo('POST', '/link-token')
    assert.deepEqual(call.body, { tenant_id: 'northwind-dental' })
    assert.equal(call.headers.authorization, `Bearer ${VALID_TOKEN}`)
    assert.match(link, /^https:\/\/app\.truto\.one\/connect-account\?link_token=trtlnk_/)
    assert.match(printed(), /connect-account\?link_token=/)
  })

  test('uses TENANT_ID when set', async () => {
    await connect({ ...deps, env: { ...deps.env, TENANT_ID: 'my-client' } })
    assert.deepEqual(callsTo('POST', '/link-token')[0].body, { tenant_id: 'my-client' })
  })

  test('the stand-in refuses a link token without a tenant, as the API does', async () => {
    await assert.rejects(connect({ ...deps, env: { ...deps.env, TENANT_ID: ' ' } }), /400 to POST \/link-token: tenant_id is required/)
  })
})

describe('accounts', () => {
  test('lists every account of the tenant, following next_cursor', async () => {
    const result = await accounts(deps)
    assert.equal(result.length, 2)
    const pages = callsTo('GET', '/integrated-account')
    assert.equal(pages.length, 2, 'one page per account at page size 1')
    assert.equal(pages[0].query.tenant_id, 'northwind-dental')
    assert.equal(pages[1].query.next_cursor, '1')
    assert.match(printed(), /HubSpot/)
    assert.match(printed(), /QuickBooks/)
  })

  test('says how to connect when the tenant has no accounts', async () => {
    await start({ accounts: [] })
    await accounts(deps)
    assert.match(printed(), /No accounts yet/)
  })
})

describe('proxy', () => {
  test('picks the preferred list resources first', () => {
    const picked = pickListResources({
      proxy: [
        { resource: 'owners', methods: [{ method: 'list' }] },
        { resource: 'contacts', methods: [{ method: 'get' }, { method: 'list' }] },
        { resource: 'notes', methods: [{ method: 'get' }] },
      ],
    })
    assert.deepEqual(picked, ['contacts', 'owners'])
  })

  test('reads each account\'s records through the Proxy API', async () => {
    const shown = await proxyDemo(deps)
    const [hubspot, quickbooks] = sampleAccounts()
    assert.deepEqual(shown, {
      [`${hubspot.id}:contacts`]: 1,
      [`${hubspot.id}:companies`]: 1,
      [`${quickbooks.id}:customers`]: 1,
      [`${quickbooks.id}:invoices`]: 1,
    })
    const call = callsTo('GET', '/proxy/contacts')[0]
    assert.deepEqual(call.query, { integrated_account_id: hubspot.id, limit: '5' })
    assert.equal(callsTo('GET', `/integrated-account/${hubspot.id}/capabilities`)[0].query.type, 'proxy')
  })

  test('the stand-in answers 404 for a resource the account lacks', async () => {
    const res = await fetch(`${fake.url}/proxy/tickets?integrated_account_id=${sampleAccounts()[0].id}`, {
      headers: { Authorization: `Bearer ${VALID_TOKEN}` },
    })
    assert.equal(res.status, 404)
  })
})

describe('mcp', () => {
  const now = () => Date.parse('2026-12-10T00:00:00Z')

  test('creates one read-only server per account and saves the URLs for its owner only', async () => {
    await start({ now })
    const servers = await createMcp({ ...deps, now })
    const creates = fake.state.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/mcp'))
    assert.equal(creates.length, 2)
    assert.deepEqual(creates[0].body, {
      name: DEMO_SERVER_NAME,
      config: { methods: ['read'] },
      expires_at: '2027-01-09T00:00:00.000Z',
    })
    const file = deps.env.MCP_SERVERS_FILE
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), servers)
    assert.equal((await stat(file)).mode & 0o777, 0o600)
  })

  test('makes an existing, wider-open file readable by its owner only', async () => {
    await writeFile(deps.env.MCP_SERVERS_FILE, '{}', { mode: 0o644 })
    await createMcp(deps)
    assert.equal((await stat(deps.env.MCP_SERVERS_FILE)).mode & 0o777, 0o600)
  })

  test('never prints a full MCP URL or token', async () => {
    const servers = await createMcp({ ...deps, printSnippets: false })
    for (const server of Object.values(servers)) {
      const secret = server.url.split('/mcp/')[1]
      assert.ok(!printed().includes(secret), 'secret printed')
    }
    assert.match(printed(), /\/mcp\/trtmcp_…\d{4}/)
  })

  test('running it again replaces the demo\'s servers instead of piling them up', async () => {
    await createMcp(deps)
    await createMcp(deps)
    await createMcp(deps)
    await createMcp(deps) // a 4th run would pass the limit of 3 if servers piled up
    for (const account of sampleAccounts()) {
      const onAccount = fake.state.servers.filter((s) => s.integrated_account_id === account.id)
      assert.equal(onAccount.length, 1)
    }
    const saved = JSON.parse(await readFile(deps.env.MCP_SERVERS_FILE, 'utf8'))
    assert.deepEqual(Object.values(saved).map((s) => s.id).sort(), fake.state.servers.map((s) => s.id).sort())
  })

  test('leaves servers it did not make alone', async () => {
    const account = sampleAccounts()[0]
    await fetch(`${fake.url}/integrated-account/${account.id}/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${VALID_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'my-own-agent' }),
    })
    await createMcp(deps)
    await cleanup(deps)
    assert.deepEqual(fake.state.servers.map((s) => s.name), ['my-own-agent'])
  })

  test('the stand-in refuses a 4th server on Free, and the script says so', async () => {
    const account = sampleAccounts()[0]
    for (const name of ['a', 'b', 'c']) {
      await fetch(`${fake.url}/integrated-account/${account.id}/mcp`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${VALID_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      })
    }
    await assert.rejects(createMcp(deps), /Maximum of 3 tokens allowed per integrated account/)
  })

  test('the stand-in refuses an account with no described tools ("not yet AI-ready")', async () => {
    const [account] = sampleAccounts()
    await start({ accounts: [{ ...account, proxy: [] }] })
    await assert.rejects(createMcp(deps), /not yet AI-ready/)
  })

  test('the stand-in refuses methods that match no tool', async () => {
    const [account] = sampleAccounts()
    await start({ accounts: [{ ...account, proxy: [{ resource: 'contacts', methods: ['create'] }] }] })
    await assert.rejects(createMcp(deps), /400 .*No tools match methods read/)
  })

  test('the stand-in refuses an expiry less than a minute away', async () => {
    const res = await fetch(`${fake.url}/integrated-account/${sampleAccounts()[0].id}/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${VALID_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'x', expires_at: new Date(Date.now() + 10_000).toISOString() }),
    })
    assert.equal(res.status, 400)
  })

  test('check lists the tools each server gives an agent: read tools only', async () => {
    await createMcp(deps)
    const tools = await checkMcp(deps)
    const names = Object.values(tools).flat()
    assert.ok(names.includes('hubspot_contacts_list'))
    assert.ok(names.includes('quickbooks_invoices_get'))
    assert.ok(!names.includes('hubspot_contacts_create'), 'write tools are not exposed')
  })

  test('check says to run the mcp step first when nothing is saved', async () => {
    await assert.rejects(checkMcp(deps), /Run `npm run mcp` first/)
  })
})

describe('cleanup', () => {
  test('deletes the demo\'s servers and the local file', async () => {
    await createMcp(deps)
    const deleted = await cleanup(deps)
    assert.equal(deleted, 2)
    assert.equal(fake.state.servers.length, 0)
    await assert.rejects(stat(deps.env.MCP_SERVERS_FILE), { code: 'ENOENT' })
  })

  test('finds the demo\'s servers by name when the local file is gone', async () => {
    await createMcp(deps)
    await rm(deps.env.MCP_SERVERS_FILE)
    assert.equal(await cleanup(deps), 2)
    assert.equal(fake.state.servers.length, 0)
  })

  test('skips an account that was deleted since', async () => {
    await writeFile(deps.env.MCP_SERVERS_FILE, JSON.stringify({ 'gone-account': { id: 'mcp-9', url: 'x' } }))
    assert.equal(await cleanup(deps), 0)
  })
})

test('git ignores .env and the saved MCP URLs', () => {
  const ignored = execFileSync('git', ['check-ignore', '.env', '.mcp-servers.json'], { cwd: root, encoding: 'utf8' })
  assert.deepEqual(ignored.trim().split('\n'), ['.env', '.mcp-servers.json'])
})
