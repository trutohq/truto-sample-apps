// A stand-in for api.truto.one, for the tests and `npm run demo`. It serves
// the team's Slack, Jira, Linear and Google Drive through the Proxy API (and
// Linear through the Custom API), and refuses what the real API and the apps
// behind it refuse. Each rule names where it comes from:
// - Truto's API: truto.one/docs (api-reference; openapi.yml for /link-token,
//   /integrated-account, /proxy and /custom).
// - The resources each app has: truto.one/integrations/detail/{slack,jira,linear,googledrive}.
// - Slack: api.slack.com/methods/{conversations.history,conversations.replies,chat.postMessage},
//   and api.slack.com/changelog/2025-05-terms-rate-limit-update-and-faq for
//   the distributed apps' limit (1 history or replies read a minute, 15 messages).
// - Jira: developer.atlassian.com/cloud/jira/platform/rest/v3 (search, issues, projects).
// - Linear: developers.linear.app/docs/graphql/working-with-the-graphql-api (errors).
// - Google Drive: developers.google.com/drive/api/reference/rest/v3/files (list, export).
import { createServer } from 'node:http'
import { seedAccounts } from './seed.mjs'

export const VALID_TOKEN = 'test-api-token'
export const SLACK_DISTRIBUTED_GAP_MS = 60_000
export const SLACK_DISTRIBUTED_LIMIT = 15

// The Proxy resources and methods each app has (integration catalog pages).
const RESOURCES = {
  slack: {
    conversations: ['list'],
    'conversation-history': ['list'],
    'conversation-replies': ['list'],
    chat: ['create'],
    me: ['list'],
    users: ['list'],
  },
  jira: { search: ['list'], issues: ['get', 'create'], projects: ['list', 'get'] },
  googledrive: { 'drive-files': ['list'], 'drive-file-export': ['get'] },
  linear: {},
}
// Google Docs, Sheets and Slides export; other files do not (files.export).
const EXPORTABLE = new Set(['application/vnd.google-apps.document', 'application/vnd.google-apps.spreadsheet', 'application/vnd.google-apps.presentation'])
const PRIORITY_ORDER = ['Highest', 'High', 'Medium', 'Low', 'Lowest']
const LINEAR_STATE = { new: 'unstarted', indeterminate: 'started', done: 'completed' }

export async function startFakeTruto({
  accounts,
  now = () => Date.now(),
  seed = {},
  pageSize = 100,
  // Failures on purpose: [{ path, method, status, remote, times, drop, hang, body, headers }].
  // `times` answers (default 1; Infinity for a lasting outage). `remote: true`
  // marks the error as the connected app's (`truto_is_remote_error`).
  faults = [],
  delayMs = 0,
  // Slack's limit for a commercially distributed app outside the Marketplace.
  slackDistributed = false,
  // Slack's own shape for a refusal: HTTP 200 with { ok: false, error }, as
  // Truto would send it if it passed Slack's answer on as it is. Slack's
  // ratelimited stays a 429 (Slack sends that one as HTTP 429).
  slackOkFalse = false,
  port = 0,
} = {}) {
  const state = {
    accounts: accounts || seedAccounts({ now: now(), ...seed }),
    calls: [],
    idempotent: new Map(),
    slackPosts: [],
    lastSlackRead: new Map(),
    nextId: 1,
  }
  const findAccount = (id) => state.accounts.find((a) => a.id === id)
  const pending = faults.map((f) => ({ times: 1, ...f }))
  const takeFault = (path, method) => {
    const fault = pending.find((f) => (f.path === path || (f.path instanceof RegExp && f.path.test(path))) && (!f.method || f.method === method) && f.times > 0)
    if (fault) fault.times--
    return fault
  }

  const send = (res, status, body, headers = {}) => {
    if (typeof body === 'string') {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...headers })
      return res.end(body)
    }
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers })
    res.end(JSON.stringify(body))
  }
  const refuse = (res, status, message, extra = {}) => send(res, status, { statusCode: status, error: errorName(status), message, ...extra })
  const faultBody = (fault) =>
    fault.body || {
      statusCode: fault.status,
      error: errorName(fault.status),
      message: fault.remote ? `The connected app answered ${fault.status}` : `Truto answered ${fault.status}`,
      ...(fault.remote ? { truto_is_remote_error: true } : {}),
    }

  const page = (url, list, max = pageSize) => {
    const size = Math.min(Number(url.searchParams.get('limit') || max), max, pageSize)
    const start = Number(url.searchParams.get('next_cursor') || 0)
    const next = start + size < list.length ? String(start + size) : null
    return { result: list.slice(start, start + size), next_cursor: next }
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    let raw = ''
    for await (const chunk of req) raw += chunk
    let body
    try {
      body = raw ? JSON.parse(raw) : undefined
    } catch {
      return refuse(res, 400, 'The body is not valid JSON')
    }
    state.calls.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, headers: req.headers })
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs))

    const fault = takeFault(url.pathname, req.method)
    if (fault?.hang) return
    if (fault?.drop) return req.socket.destroy()
    if (fault) return send(res, fault.status, faultBody(fault), fault.headers || {})

    // Every call needs `Authorization: Bearer <API token>` (openapi.yml BearerAuth).
    if (req.headers.authorization !== `Bearer ${VALID_TOKEN}`) return refuse(res, 401, 'Unauthorized')

    if (req.method === 'POST' && url.pathname === '/link-token') {
      // New connection: tenant_id. Reconnect: integrated_account_id and not tenant_id (openapi.yml /link-token).
      if (body?.integrated_account_id) {
        if (body.tenant_id) return refuse(res, 400, 'Do not send tenant_id when reauthorizing an integrated account')
        if (!findAccount(body.integrated_account_id)) return refuse(res, 404, 'Integrated account not found')
      } else if (!body?.tenant_id) {
        return refuse(res, 400, 'tenant_id is required')
      }
      return send(res, 201, { link_token: `trtlnk_${'a'.repeat(64)}` })
    }

    if (req.method === 'GET' && url.pathname === '/integrated-account') {
      const tenant = url.searchParams.get('tenant_id')
      return send(res, 200, page(url, state.accounts.filter((a) => !tenant || a.tenant_id === tenant).map(publicAccount)))
    }

    const deletePath = url.pathname.match(/^\/integrated-account\/([^/]+)$/)
    if (deletePath && req.method === 'DELETE') {
      const account = findAccount(deletePath[1])
      if (!account) return refuse(res, 404, 'Integrated account not found')
      state.accounts = state.accounts.filter((a) => a !== account)
      return send(res, 200, { id: account.id })
    }

    const proxy = url.pathname.match(/^\/proxy\/([^/]+)(?:\/([^/]+))?$/)
    const custom = url.pathname === '/custom/graphql'
    if (!proxy && !custom) return refuse(res, 404, 'Not Found')
    const accountId = url.searchParams.get('integrated_account_id')
    if (!accountId) return refuse(res, 400, 'integrated_account_id is required')
    const account = findAccount(accountId)
    if (!account) return refuse(res, 404, 'Integrated account not found')
    if (account.status === 'needs_reauth') {
      return send(res, 401, { statusCode: 401, error: 'Unauthorized', message: 'The integrated account needs to be reconnected.', truto_error_code: 'integrated_account_needs_reauth' })
    }
    const integration = account.integration.name

    // Idempotency-Key: the same key, path and account within 24 hours returns
    // the first answer, whatever its status (openapi.yml IdempotencyKey).
    const key = req.headers['idempotency-key']
    const memo = key && `${key}|${url.pathname}|${accountId}`
    if (memo && state.idempotent.has(memo)) {
      const first = state.idempotent.get(memo)
      return send(res, first.status, first.body)
    }
    const answer = (status, payload, headers) => {
      if (memo) state.idempotent.set(memo, { status, body: payload })
      return send(res, status, payload, headers)
    }
    const appError = (status, payload, headers) => answer(status, { ...payload, truto_is_remote_error: true }, headers)
    const data = account.data

    if (custom) {
      // The Custom API's graphql path exists only on Linear here; POST only.
      if (integration !== 'linear' || req.method !== 'POST') return refuse(res, 400, `Custom method graphql is not defined for ${integration}`)
      return linear({ data, body, answer, appError })
    }

    const [, resource, recordId] = proxy
    const method =
      req.method === 'GET' ? (recordId ? 'get' : 'list') : req.method === 'POST' && !recordId ? 'create' : req.method === 'PATCH' && recordId ? 'update' : req.method === 'DELETE' && recordId ? 'delete' : null
    if (!RESOURCES[integration]?.[resource]?.includes(method)) return refuse(res, 400, `Method ${method} is not defined for resource ${resource}`)

    const args = { account, data, resource, recordId, method, url, body, answer, appError }
    if (integration === 'slack') return slack(args)
    if (integration === 'jira') return jira(args)
    return drive(args)
  })

  // Slack's Web API, as the Proxy API passes it on. Slack refuses with
  // { ok: false, error: "<name>" }; Truto passes that on as the app's error.
  function slack({ account, data, resource, method, url, body, answer, appError }) {
    const slackError = (error, extra = {}, status = 400, headers) =>
      slackOkFalse && status !== 429 ? answer(200, { ok: false, error, ...extra }) : appError(status, { ok: false, error, message: error, ...extra }, headers)
    const channelOf = (id) => data.channels.find((c) => c.id === id)
    const needs = (scope) => {
      if (!account.missingScopes?.includes(scope)) return false
      slackError('missing_scope', { needed: scope, provided: 'channels:read' })
      return true
    }
    // The channel must exist (channel_not_found) and the bot must be in it (not_in_channel).
    const openChannel = (id) => {
      const c = channelOf(id)
      if (!c) {
        slackError('channel_not_found')
        return null
      }
      if (!c.member) {
        slackError('not_in_channel')
        return null
      }
      return c
    }

    if (resource === 'me') return answer(200, { ok: true, user_id: data.botUserId, user: 'teammate', team: 'Northwind' })
    if (resource === 'users') {
      if (needs('users:read')) return
      return answer(200, page(url, Object.entries(data.users).map(([id, name]) => ({ id, name: name.toLowerCase().replace(/\s+/g, '.'), real_name: name }))))
    }
    if (resource === 'conversations') {
      if (needs('channels:read')) return
      return answer(200, page(url, data.channels.map((c) => ({ id: c.id, name: c.name, is_channel: true, is_member: c.member, is_archived: false }))))
    }

    if (resource === 'conversation-history' || resource === 'conversation-replies') {
      if (needs('channels:history')) return
      const id = url.searchParams.get('channel')
      if (!id) return slackError('channel_not_found')
      // Distributed apps: one history or replies read a minute, 15 messages a page.
      let limit = Number(url.searchParams.get('limit') || 100)
      if (slackDistributed) {
        const last = state.lastSlackRead.get(account.id)
        if (last !== undefined && now() - last < SLACK_DISTRIBUTED_GAP_MS) {
          return slackError('ratelimited', {}, 429, { 'Retry-After': String(Math.ceil((SLACK_DISTRIBUTED_GAP_MS - (now() - last)) / 1000)) })
        }
        state.lastSlackRead.set(account.id, now())
        limit = Math.min(limit, SLACK_DISTRIBUTED_LIMIT)
      }
      if (!openChannel(id)) return
      // oldest is exclusive by default (inclusive=false).
      const oldest = url.searchParams.get('oldest') || '0'
      const all = data.messages[id]
      const repliesOf = (ts) => all.filter((m) => m.thread_ts === ts && m.ts !== ts)
      const withThread = (m) => {
        const replies = repliesOf(m.ts)
        return replies.length ? { ...m, thread_ts: m.ts, reply_count: replies.length, latest_reply: replies.reduce((x, r) => (r.ts > x ? r.ts : x), '0') } : m
      }
      const paged = (list) => {
        const size = Math.min(limit, pageSize)
        const start = Number(url.searchParams.get('next_cursor') || 0)
        const next = start + size < list.length ? String(start + size) : null
        return { result: list.slice(start, start + size), next_cursor: next }
      }
      if (resource === 'conversation-history') {
        // Newest first; thread replies are left out (their parent carries reply_count).
        const listed = all.filter((m) => !m.thread_ts && m.ts > oldest).map(withThread).sort((a, b) => (a.ts < b.ts ? 1 : -1))
        return answer(200, paged(listed))
      }
      const ts = url.searchParams.get('ts')
      const parent = all.find((m) => m.ts === ts && !m.thread_ts)
      if (!ts || !parent) return slackError('thread_not_found')
      // The parent first, then the replies after `oldest`, oldest first.
      const replies = repliesOf(ts).filter((m) => m.ts > oldest).sort((a, b) => (a.ts < b.ts ? -1 : 1))
      return answer(200, paged([withThread(parent), ...replies]))
    }

    if (resource === 'chat' && method === 'create') {
      if (needs('chat:write')) return
      if (!body?.channel) return slackError('channel_not_found')
      if (!body.text || !String(body.text).trim()) return slackError('no_text')
      if (String(body.text).length > 40_000) return slackError('msg_too_long')
      if (!openChannel(body.channel)) return
      if (body.thread_ts && !data.messages[body.channel].some((m) => m.ts === body.thread_ts && !m.thread_ts)) return slackError('thread_not_found')
      const ts = `${Math.floor(now() / 1000)}.${String(900000 + state.nextId++).padStart(6, '0')}`
      const message = { ts, user: data.botUserId, bot_id: 'B0TEAMMATE', text: body.text, type: 'message', ...(body.thread_ts ? { thread_ts: body.thread_ts } : {}) }
      data.messages[body.channel].push(message)
      state.slackPosts.push({ channel: body.channel, ...message })
      return answer(200, { ok: true, channel: body.channel, ts, message })
    }
    return slackError('unknown_method')
  }

  // Jira Cloud's REST API v3, as the Proxy API passes it on.
  function jira({ data, resource, recordId, method, url, body, answer, appError }) {
    const jiraError = (status, errorMessages, errors = {}) => appError(status, { errorMessages, errors })
    const view = (i, withDescription) => ({
      id: i.id,
      key: i.key,
      fields: {
        summary: i.title,
        status: { name: i.status, statusCategory: { key: i.category } },
        priority: { name: i.priority },
        assignee: i.assignee ? { displayName: i.assignee } : null,
        labels: i.labels,
        issuetype: { name: i.type },
        project: { key: i.project },
        updated: i.updated,
        ...(withDescription ? { description: i.adf || textToAdf(i.description) } : {}),
      },
    })

    if (resource === 'projects') {
      if (method === 'list') return answer(200, page(url, data.projects.map(({ issueTypes: _t, ...p }) => p)))
      const p = data.projects.find((x) => x.key === recordId || x.id === recordId)
      if (!p) return jiraError(404, [`No project could be found with key '${recordId}'.`])
      return answer(200, { id: p.id, key: p.key, name: p.name, issueTypes: [...p.issueTypes.map((name, i) => ({ id: String(i + 1), name, subtask: false })), { id: '99', name: 'Sub-task', subtask: true }] })
    }

    if (resource === 'search') {
      const jql = url.searchParams.get('jql')
      // The enhanced search needs a bounded query (api-group-issue-search, "Search for issues using JQL").
      if (!jql) return jiraError(400, ['Unbounded JQL queries are not allowed here. Please add a search restriction to your query.'])
      const [where, order] = jql.split(/\s+ORDER BY\s+/i)
      if (order && !/^(priority|updated|created)( (ASC|DESC))?(, (priority|updated|created)( (ASC|DESC))?)*$/.test(order.trim())) {
        return jiraError(400, [`Error in the JQL Query: '${order}' is not a valid ordering.`])
      }
      let list = [...data.issues]
      for (const clause of where.split(/\s+AND\s+/)) {
        const m = clause.trim().match(/^(\w+)\s*(=|!=|~|>=)\s*(?:"((?:[^"\\]|\\.)*)"|(\S+))$/)
        if (!m) return jiraError(400, [`Error in the JQL Query: Expecting operator but got '${clause.trim()}'.`])
        const [, field, op, quoted, bare] = m
        const value = (quoted ?? bare).replace(/\\(.)/g, '$1')
        if (field === 'project' && op === '=') {
          if (!data.projects.some((p) => p.key === value)) return jiraError(400, [`The value '${value}' does not exist for the field 'project'.`])
          list = list.filter((i) => i.project === value)
        } else if (field === 'statusCategory' && op === '!=' && value === 'Done') list = list.filter((i) => i.category !== 'done')
        else if (field === 'labels' && op === '=') list = list.filter((i) => i.labels.some((l) => l.toLowerCase() === value.toLowerCase()))
        else if (field === 'text' && op === '~') {
          const words = value.toLowerCase().split(/\s+/).filter(Boolean)
          list = list.filter((i) => words.every((w) => `${i.title} ${i.description}`.toLowerCase().includes(w)))
        } else if (field === 'created' && op === '>=' && /^-\d+d$/.test(value)) {
          // every seeded issue is newer than a year
        } else return jiraError(400, [`Field '${field}' does not exist or you do not have permission to view it.`])
      }
      list.sort((a, b) => PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority) || (a.updated < b.updated ? 1 : -1))
      const max = Math.min(Number(url.searchParams.get('maxResults') || 50), 5000)
      return answer(200, page(url, list.map((i) => view(i)), max))
    }

    if (resource === 'issues' && method === 'get') {
      const i = data.issues.find((x) => x.key === recordId || x.id === recordId)
      if (!i) return jiraError(404, ['Issue does not exist or you do not have permission to see it.'])
      return answer(200, view(i, true))
    }

    if (resource === 'issues' && method === 'create') {
      const f = body?.fields || {}
      const errors = {}
      const project = data.projects.find((p) => p.key === f.project?.key || p.id === f.project?.id)
      if (!project) errors.project = 'valid project is required'
      if (!f.summary || !String(f.summary).trim()) errors.summary = 'You must specify a summary of the issue.'
      else if (String(f.summary).length > 255) errors.summary = 'Summary must be less than 255 characters.'
      if (project && !project.issueTypes.includes(f.issuetype?.name)) errors.issuetype = 'Specify a valid issue type'
      if (!project && !f.issuetype?.name) errors.issuetype = 'Specify an issue type'
      if (f.description !== undefined && !(f.description && typeof f.description === 'object' && f.description.type === 'doc' && f.description.version === 1)) {
        errors.description = 'Operation value must be an Atlassian Document (see the Atlassian Document Format)'
      }
      if (Object.keys(errors).length) return jiraError(400, [], errors)
      const n = data.issues.filter((i) => i.project === project.key).length + 1
      const issue = {
        n,
        id: String(30000 + state.nextId++),
        key: `${project.key}-${n}`,
        project: project.key,
        title: f.summary,
        type: f.issuetype.name,
        status: 'To Do',
        category: 'new',
        priority: 'Medium',
        assignee: null,
        labels: [],
        description: adfText(f.description),
        adf: f.description,
        updated: new Date(now()).toISOString(),
      }
      data.issues.push(issue)
      return answer(201, { id: issue.id, key: issue.key, self: `https://northwind.atlassian.net/rest/api/3/issue/${issue.id}` })
    }
    return jiraError(400, [`Unsupported ${method} on ${resource}`])
  }

  // Linear's GraphQL API through Truto's Custom API. Linear answers a query
  // it cannot run with 400 GRAPHQL_VALIDATION_FAILED, and an error while
  // running it (a missing issue, a bad input) with 200 and `errors`.
  function linear({ data, body, answer, appError }) {
    const op = String(body?.query || '').match(/^\s*(query|mutation)\s+(\w+)/)?.[2]
    const v = body?.variables || {}
    const failed = (message, code, status = 200) =>
      (status === 200 ? answer : appError)(status, { errors: [{ message, extensions: { code, type: code === 'GRAPHQL_VALIDATION_FAILED' ? 'graphql error' : 'invalid input', userPresentableMessage: message } }], data: null })
    const node = (i) => ({
      identifier: i.key,
      title: i.title,
      url: `https://linear.app/northwind/issue/${i.key}`,
      priorityLabel: i.priority === 'Highest' ? 'Urgent' : i.priority === 'Lowest' ? 'No priority' : i.priority,
      updatedAt: i.updated,
      state: { name: i.status, type: LINEAR_STATE[i.category] },
      assignee: i.assignee ? { name: i.assignee } : null,
      labels: { nodes: i.labels.map((name) => ({ name })) },
      team: { key: data.teams.find((t) => t.id === i.team)?.key },
      description: i.description,
    })

    if (op === 'Teams') return answer(200, { data: { teams: { nodes: data.teams } } })
    if (op === 'Issue') {
      if (typeof v.id !== 'string') return failed('Variable "$id" of required type "String!" was not provided.', 'GRAPHQL_VALIDATION_FAILED', 400)
      const i = data.issues.find((x) => x.key === v.id || x.id === v.id)
      if (!i) return failed('Entity not found: Issue', 'INVALID_INPUT')
      return answer(200, { data: { issue: node(i) } })
    }
    if (op === 'Issues') {
      if (v.first !== undefined && (!Number.isInteger(v.first) || v.first > 250)) return failed('Argument Validation Error: first must not be greater than 250', 'INVALID_INPUT')
      const f = v.filter || {}
      const known = new Set(['state', 'labels', 'team', 'or'])
      const unknown = Object.keys(f).find((k) => !known.has(k))
      if (unknown) return failed(`Field "${unknown}" is not defined by type "IssueFilter".`, 'GRAPHQL_VALIDATION_FAILED', 400)
      let list = [...data.issues]
      if (f.state?.type?.nin) list = list.filter((i) => !f.state.type.nin.includes(LINEAR_STATE[i.category]))
      if (f.labels?.name?.eqIgnoreCase) list = list.filter((i) => i.labels.some((l) => l.toLowerCase() === f.labels.name.eqIgnoreCase.toLowerCase()))
      if (f.team?.key?.eq) list = list.filter((i) => data.teams.find((t) => t.id === i.team)?.key === f.team.key.eq)
      if (f.or) {
        const text = (f.or[0]?.title?.containsIgnoreCase || '').toLowerCase()
        list = list.filter((i) => `${i.title}\n${i.description}`.toLowerCase().includes(text))
      }
      list.sort((a, b) => (a.updated < b.updated ? 1 : -1))
      const first = v.first || 50
      const start = v.after ? Number(Buffer.from(v.after, 'base64').toString()) : 0
      const nodes = list.slice(start, start + first).map(node)
      const hasNextPage = start + first < list.length
      return answer(200, { data: { issues: { nodes, pageInfo: { hasNextPage, endCursor: hasNextPage ? Buffer.from(String(start + first)).toString('base64') : null } } } })
    }
    if (op === 'IssueCreate') {
      const input = v.input
      if (!input || typeof input !== 'object') return failed('Variable "$input" of required type "IssueCreateInput!" was not provided.', 'GRAPHQL_VALIDATION_FAILED', 400)
      if (!input.teamId) return failed('Field "IssueCreateInput.teamId" of required type "String!" was not provided.', 'GRAPHQL_VALIDATION_FAILED', 400)
      const team = data.teams.find((t) => t.id === input.teamId)
      if (!team) return failed('Entity not found: Team', 'INVALID_INPUT')
      if (!input.title || !String(input.title).trim()) return failed('Argument Validation Error: title should not be empty', 'INVALID_INPUT')
      const n = data.issues.filter((i) => i.team === team.id).length + 1
      const issue = { n, id: `lin_new_${state.nextId++}`, key: `${team.key}-${n}`, team: team.id, title: input.title, description: input.description || '', type: 'Issue', status: 'Todo', category: 'new', priority: 'Medium', assignee: null, labels: [], updated: new Date(now()).toISOString() }
      data.issues.push(issue)
      return answer(200, { data: { issueCreate: { success: true, issue: { identifier: issue.key, url: `https://linear.app/northwind/issue/${issue.key}` } } } })
    }
    return failed(`Cannot query: unknown operation ${op || '(none)'}.`, 'GRAPHQL_VALIDATION_FAILED', 400)
  }

  // Google Drive API v3, as the Proxy API passes it on.
  function drive({ account, data, resource, recordId, url, answer, appError }) {
    const driveError = (status, message, reason, location) => appError(status, { error: { code: status, message, errors: [{ message, domain: 'global', reason, ...(location ? { location, locationType: 'parameter' } : {}) }] } })
    if (account.missingScopes?.length) {
      return appError(403, {
        statusCode: 403,
        error: 'Forbidden',
        message: 'Request had insufficient authentication scopes.',
        truto_error_insight: { forbidden_error: { value: { refusal_basis: 'scopes_missing', missing_scopes: account.missingScopes } } },
      })
    }
    if (resource === 'drive-files') {
      const q = url.searchParams.get('q') || ''
      const size = Number(url.searchParams.get('pageSize') || 100)
      if (size < 1 || size > 1000) return driveError(400, `Invalid value '${size}'. Values must be within the range: [1, 1000]`, 'invalid', 'pageSize')
      let files = data.files.filter((f) => !f.trashed)
      if (q) {
        const m = q.match(/^fullText contains '((?:[^'\\]|\\.)*)'(?: and trashed = false)?$/)
        if (!m) return driveError(400, 'Invalid Value', 'invalid', 'q')
        const text = m[1].replace(/\\(.)/g, '$1').toLowerCase()
        files = files.filter((f) => `${f.name}\n${f.text}`.toLowerCase().includes(text))
      }
      files.sort((a, b) => (a.modifiedTime < b.modifiedTime ? 1 : -1))
      return answer(200, page(url, files.map(({ text: _t, trashed: _x, ...f }) => f), size))
    }
    const file = data.files.find((f) => f.id === recordId)
    if (!file) return driveError(404, `File not found: ${recordId}.`, 'notFound', 'fileId')
    if (!url.searchParams.get('mimeType')) return driveError(400, 'Required parameter: mimeType', 'required', 'mimeType')
    if (!EXPORTABLE.has(file.mimeType)) return driveError(403, 'Export only supports Docs Editors files.', 'fileNotExportable')
    return answer(200, `${file.name}\n\n${file.text}`)
  }

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  const accountOf = (name) => state.accounts.find((a) => a.integration?.name === name)
  return {
    url: baseUrl,
    state,
    // For `npm run demo`: puts one app's sample account back, as if connected again.
    restore: (integration) => {
      if (accountOf(integration)) return false
      const fresh = seedAccounts({ now: now(), ...seed, connected: [integration] })[0]
      if (!fresh) return false
      state.accounts.push(fresh)
      return true
    },
    // A person writes in Slack (tests and the demo).
    slackSay: ({ channel, user, text, threadTs, at = now() }) => {
      const data = accountOf('slack').data
      const ts = `${Math.floor(at / 1000)}.${String(500000 + state.nextId++).padStart(6, '0')}`
      data.messages[channel].push({ ts, user, text, type: 'message', ...(threadTs ? { thread_ts: threadTs } : {}) })
      return ts
    },
    close: () =>
      new Promise((resolve) => {
        server.close(resolve)
        server.closeAllConnections()
      }),
  }
}

function textToAdf(text) {
  return { type: 'doc', version: 1, content: String(text || '').split('\n').map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) }
}

function adfText(node) {
  if (!node) return ''
  if (node.type === 'text') return node.text || ''
  const inner = (node.content || []).map(adfText).join('')
  return node.type === 'paragraph' ? `${inner}\n` : inner
}

function publicAccount({ data: _data, missingScopes: _missing, ...rest }) {
  return rest
}

function errorName(status) {
  return (
    {
      400: 'Bad Request',
      401: 'Unauthorized',
      402: 'Payment Required',
      403: 'Forbidden',
      404: 'Not Found',
      409: 'Conflict',
      429: 'Too Many Requests',
      500: 'Internal Server Error',
      502: 'Bad Gateway',
      503: 'Service Unavailable',
      504: 'Gateway Timeout',
    }[status] || 'Error'
  )
}
