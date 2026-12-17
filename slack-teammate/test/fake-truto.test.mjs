// The stand-in refuses what Truto and the apps behind it refuse: one test per
// refusal, so a test against the stand-in can't pass where the real API fails.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { seedAccounts, TENANT_ID } from './seed.mjs'
import { NOW } from './helpers.mjs'

let fake
let clock = NOW
const call = async (method, path, { body, token = VALID_TOKEN, headers = {} } = {}) => {
  const response = await fetch(fake.url + path, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await response.text()
  let parsed = text
  try {
    parsed = JSON.parse(text)
  } catch {
    // a text answer (Drive's export)
  }
  return { status: response.status, body: parsed, headers: response.headers }
}
const at = (account, path) => `/proxy/${path}${path.includes('?') ? '&' : '?'}integrated_account_id=${account}`
const slack = (path) => at('ia_slack_northwind', path)
const jira = (path) => at('ia_jira_northwind', path)
const drive = (path) => at('ia_drive_northwind', path)
const graphql = (query, variables, account = 'ia_linear_northwind', headers) =>
  call('POST', `/custom/graphql?integrated_account_id=${account}`, { body: { query, variables }, headers })
const LAUNCH = 'C01LAUNCH'

describe('the stand-in for Truto', () => {
  before(async () => {
    const accounts = seedAccounts({ now: NOW, connected: ['slack', 'jira', 'linear', 'googledrive'] })
    accounts.push({ ...accounts[0], id: 'ia_slack_paused', status: 'needs_reauth' })
    accounts.push({ ...accounts[0], id: 'ia_slack_noscope', missingScopes: ['chat:write'] })
    accounts.push({ ...accounts[3], id: 'ia_drive_noscope', missingScopes: ['https://www.googleapis.com/auth/drive.readonly'] })
    fake = await startFakeTruto({ accounts, now: () => clock })
  })
  after(() => fake.close())

  describe('Truto', () => {
    test('401 without the Bearer token, and with a wrong one', async () => {
      assert.equal((await call('GET', '/integrated-account', { token: null })).status, 401)
      assert.equal((await call('GET', '/integrated-account', { token: 'wrong' })).status, 401)
    })

    test('link token: 400 without tenant_id, 400 with both ids, 404 for an unknown account', async () => {
      assert.equal((await call('POST', '/link-token', { body: {} })).status, 400)
      assert.equal((await call('POST', '/link-token', { body: { integrated_account_id: 'ia_jira_northwind', tenant_id: TENANT_ID } })).status, 400)
      assert.equal((await call('POST', '/link-token', { body: { integrated_account_id: 'ia_nope' } })).status, 404)
      assert.equal((await call('POST', '/link-token', { body: { tenant_id: TENANT_ID } })).status, 201)
    })

    test('the account list leaves out the data', async () => {
      const r = await call('GET', `/integrated-account?tenant_id=${TENANT_ID}`)
      assert.ok(r.body.result.length >= 4)
      assert.ok(r.body.result.every((a) => !('data' in a) && !('missingScopes' in a)))
    })

    test('DELETE an unknown account: 404', async () => {
      assert.equal((await call('DELETE', '/integrated-account/ia_nope')).status, 404)
    })

    test('a Proxy call without integrated_account_id: 400; an unknown account: 404', async () => {
      assert.equal((await call('GET', '/proxy/conversations')).status, 400)
      assert.equal((await call('GET', at('ia_nope', 'conversations'))).status, 404)
    })

    test('a paused account: 401 integrated_account_needs_reauth', async () => {
      const r = await call('GET', at('ia_slack_paused', 'conversations'))
      assert.equal(r.status, 401)
      assert.equal(r.body.truto_error_code, 'integrated_account_needs_reauth')
    })

    test('a resource or method the app does not have: 400', async () => {
      assert.equal((await call('GET', slack('reactions'))).status, 400)
      assert.equal((await call('DELETE', jira('issues/ATLAS-1'))).status, 400)
      assert.equal((await call('POST', drive('drive-files'), { body: {} })).status, 400)
    })

    test('the Custom API graphql path exists only for Linear', async () => {
      assert.equal((await graphql('query Teams { teams { nodes { id } } }', {}, 'ia_jira_northwind')).status, 400)
    })

    test('the same Idempotency-Key answers the first answer, an error too', async () => {
      const headers = { 'Idempotency-Key': 'test-key-1' }
      const first = await call('POST', slack('chat'), { body: { channel: LAUNCH }, headers })
      assert.equal(first.body.error, 'no_text')
      const again = await call('POST', slack('chat'), { body: { channel: LAUNCH, text: 'Hi' }, headers })
      assert.equal(again.status, first.status)
      assert.equal(again.body.error, 'no_text')
      assert.equal(fake.state.slackPosts.length, 0)
    })
  })

  describe('Slack', () => {
    test('history: channel_not_found for an unknown channel, not_in_channel where the bot is not', async () => {
      const unknown = await call('GET', slack('conversation-history?channel=C0NOPE'))
      assert.equal(unknown.status, 400)
      assert.equal(unknown.body.error, 'channel_not_found')
      assert.equal(unknown.body.truto_is_remote_error, true)
      const outside = await call('GET', slack('conversation-history?channel=C04RANDOM'))
      assert.equal(outside.body.error, 'not_in_channel')
    })

    test('with slackOkFalse, a refusal is Slack\'s own shape: 200 with ok false; ratelimited stays 429', async () => {
      const other = await startFakeTruto({ now: () => clock, slackOkFalse: true, slackDistributed: true })
      try {
        const get = (path) => fetch(`${other.url}/proxy/${path}&integrated_account_id=ia_slack_northwind`, { headers: { Authorization: `Bearer ${VALID_TOKEN}` } })
        const refused = await get('conversation-history?channel=C04RANDOM')
        assert.equal(refused.status, 200)
        assert.deepEqual(await refused.json(), { ok: false, error: 'not_in_channel' })
        const limited = await get(`conversation-history?channel=${LAUNCH}`)
        assert.equal(limited.status, 429)
      } finally {
        await other.close()
      }
    })

    test('history lists top-level messages after oldest, newest first, with thread counts', async () => {
      const oldest = `${Math.floor((NOW - 7 * 86_400_000) / 1000)}.000000`
      const r = await call('GET', slack(`conversation-history?channel=${LAUNCH}&oldest=${oldest}`))
      assert.equal(r.status, 200)
      const list = r.body.result
      assert.ok(list.every((m) => m.ts > oldest && (!m.thread_ts || m.thread_ts === m.ts)))
      assert.ok(list[0].ts > list.at(-1).ts)
      assert.equal(list[0].reply_count, 4)
      assert.ok(list[0].latest_reply > list[0].ts)
    })

    test('replies: thread_not_found for an unknown thread', async () => {
      const r = await call('GET', slack(`conversation-replies?channel=${LAUNCH}&ts=1111111111.000000`))
      assert.equal(r.body.error, 'thread_not_found')
    })

    test('chat: no_text, not_in_channel, thread_not_found, missing_scope', async () => {
      assert.equal((await call('POST', slack('chat'), { body: { channel: LAUNCH, text: '  ' } })).body.error, 'no_text')
      assert.equal((await call('POST', slack('chat'), { body: { channel: 'C04RANDOM', text: 'Hi' } })).body.error, 'not_in_channel')
      assert.equal((await call('POST', slack('chat'), { body: { channel: LAUNCH, text: 'Hi', thread_ts: '1111111111.000000' } })).body.error, 'thread_not_found')
      const scope = await call('POST', at('ia_slack_noscope', 'chat'), { body: { channel: LAUNCH, text: 'Hi' } })
      assert.equal(scope.body.error, 'missing_scope')
      assert.equal(fake.state.slackPosts.length, 0)
    })

    test('chat posts in a thread', async () => {
      const parent = (await call('GET', slack(`conversation-history?channel=${LAUNCH}`))).body.result[0]
      const r = await call('POST', slack('chat'), { body: { channel: LAUNCH, text: 'On it.', thread_ts: parent.ts } })
      assert.equal(r.status, 200)
      assert.equal(r.body.ok, true)
      assert.equal(fake.state.slackPosts.at(-1).thread_ts, parent.ts)
    })
  })

  describe('Slack, as a distributed app', () => {
    let limited
    before(async () => {
      limited = await startFakeTruto({ accounts: seedAccounts({ now: NOW }), now: () => clock, slackDistributed: true })
    })
    after(() => limited.close())
    const read = async (path) => {
      const r = await fetch(`${limited.url}/proxy/${path}&integrated_account_id=ia_slack_northwind`, { headers: { Authorization: `Bearer ${VALID_TOKEN}` } })
      return { status: r.status, body: await r.json(), retryAfter: r.headers.get('retry-after') }
    }

    test('a second history read within a minute: 429 ratelimited with Retry-After; pages hold 15 messages', async () => {
      const first = await read(`conversation-history?channel=${LAUNCH}&limit=200`)
      assert.equal(first.status, 200)
      assert.ok(first.body.result.length <= 15)
      const second = await read(`conversation-replies?channel=${LAUNCH}&ts=${first.body.result[0].ts}`)
      assert.equal(second.status, 429)
      assert.equal(second.body.error, 'ratelimited')
      assert.equal(second.body.truto_is_remote_error, true)
      assert.equal(second.retryAfter, '60')
      clock += 60_000
      assert.equal((await read(`conversation-history?channel=${LAUNCH}`)).status, 200)
      clock = NOW
    })
  })

  describe('Jira', () => {
    test('search: 400 without jql', async () => {
      const r = await call('GET', jira('search'))
      assert.equal(r.status, 400)
      assert.match(r.body.errorMessages[0], /Unbounded JQL/)
    })

    test('search: 400 for a clause it does not know, and for an unknown project', async () => {
      assert.equal((await call('GET', jira(`search?jql=${encodeURIComponent('assignee in membersOf("x")')}`))).status, 400)
      const r = await call('GET', jira(`search?jql=${encodeURIComponent('project = "NOPE"')}`))
      assert.equal(r.status, 400)
      assert.match(r.body.errorMessages[0], /does not exist for the field 'project'/)
    })

    test('search finds the open blockers', async () => {
      const jql = 'project = "ATLAS" AND statusCategory != Done AND labels = "blocker" ORDER BY priority DESC, updated DESC'
      const r = await call('GET', jira(`search?jql=${encodeURIComponent(jql)}`))
      assert.equal(r.status, 200)
      assert.equal(r.body.result.length, 4)
      assert.equal(r.body.result[0].fields.priority.name, 'Highest')
    })

    test('an unknown issue: 404', async () => {
      assert.equal((await call('GET', jira('issues/ATLAS-999'))).status, 404)
    })

    test('a project lists its issue types; OPS has no Bug', async () => {
      const r = await call('GET', jira('projects/OPS'))
      assert.deepEqual(r.body.issueTypes.filter((t) => !t.subtask).map((t) => t.name), ['Task'])
      assert.equal((await call('GET', jira('projects/NOPE'))).status, 404)
    })

    test('create: 400 without a summary, for an unknown project, an issue type the project lacks, or a text description', async () => {
      const adf = { type: 'doc', version: 1, content: [] }
      const base = { project: { key: 'ATLAS' }, summary: 'A bug', issuetype: { name: 'Bug' }, description: adf }
      const errorsOf = async (fields) => (await call('POST', jira('issues'), { body: { fields: { ...base, ...fields } } })).body.errors
      assert.ok((await errorsOf({ summary: '' })).summary)
      assert.ok((await errorsOf({ project: { key: 'NOPE' } })).project)
      assert.ok((await errorsOf({ project: { key: 'OPS' } })).issuetype)
      assert.ok((await errorsOf({ description: 'plain text' })).description)
      const made = await call('POST', jira('issues'), { body: { fields: base } })
      assert.equal(made.status, 201)
      assert.match(made.body.key, /^ATLAS-\d+$/)
    })
  })

  describe('Linear', () => {
    test('an unknown operation or field: 400 GRAPHQL_VALIDATION_FAILED', async () => {
      const r = await graphql('query Nope { nope }', {})
      assert.equal(r.status, 400)
      assert.equal(r.body.errors[0].extensions.code, 'GRAPHQL_VALIDATION_FAILED')
      const field = await graphql('query Issues($filter: IssueFilter) { issues { nodes { id } } }', { filter: { colour: 'red' } })
      assert.equal(field.status, 400)
    })

    test('a missing issue: 200 with errors "Entity not found"', async () => {
      const r = await graphql('query Issue($id: String!) { issue(id: $id) { id } }', { id: 'ATL-999' })
      assert.equal(r.status, 200)
      assert.match(r.body.errors[0].message, /Entity not found/)
    })

    test('issueCreate: refuses no teamId, an unknown team, an empty title', async () => {
      const q = 'mutation IssueCreate($input: IssueCreateInput!) { issueCreate(input: $input) { success } }'
      assert.equal((await graphql(q, { input: { title: 'x' } })).status, 400)
      assert.match((await graphql(q, { input: { teamId: 'team_nope', title: 'x' } })).body.errors[0].message, /Team/)
      assert.match((await graphql(q, { input: { teamId: 'team_atl', title: ' ' } })).body.errors[0].message, /title/)
      const made = await graphql(q, { input: { teamId: 'team_atl', title: 'A bug' } })
      assert.equal(made.body.data.issueCreate.success, true)
    })

    test('first over 250: argument validation error', async () => {
      const r = await graphql('query Issues($first: Int) { issues { nodes { id } } }', { first: 500 })
      assert.match(r.body.errors[0].message, /Argument Validation Error/)
    })
  })

  describe('Google Drive', () => {
    test('a q it cannot parse: 400 invalid q', async () => {
      const r = await call('GET', drive(`drive-files?q=${encodeURIComponent('name has pricing')}`))
      assert.equal(r.status, 400)
      assert.equal(r.body.error.errors[0].location, 'q')
    })

    test('search finds the pricing doc', async () => {
      const r = await call('GET', drive(`drive-files?q=${encodeURIComponent("fullText contains 'pricing' and trashed = false")}`))
      assert.ok(r.body.result.some((f) => f.name === 'Pricing 2027'))
    })

    test('export: 404 for an unknown file, 403 fileNotExportable for a PDF, 400 without mimeType', async () => {
      assert.equal((await call('GET', drive('drive-file-export/nope?mimeType=text/plain'))).status, 404)
      const files = (await call('GET', drive('drive-files'))).body.result
      const pdf = files.find((f) => f.mimeType === 'application/pdf')
      const r = await call('GET', drive(`drive-file-export/${pdf.id}?mimeType=text/plain`))
      assert.equal(r.status, 403)
      assert.equal(r.body.error.errors[0].reason, 'fileNotExportable')
      assert.equal((await call('GET', drive(`drive-file-export/${files[0].id}`))).status, 400)
    })

    test('an account without the Drive scope: 403 scopes_missing', async () => {
      const r = await call('GET', at('ia_drive_noscope', 'drive-files'))
      assert.equal(r.status, 403)
      assert.equal(r.body.truto_error_insight.forbidden_error.value.refusal_basis, 'scopes_missing')
    })
  })
})
