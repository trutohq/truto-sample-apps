// Linear through Truto's Custom API: Linear has one GraphQL endpoint, which
// Truto's /custom/graphql passes on (POST to https://api.linear.app/graphql).
// Linear answers its errors in an `errors` array, sometimes with HTTP 200.
import { TrutoApiError } from '../truto.mjs'

const PATH = '/custom/graphql'
const ISSUE_FIELDS = 'identifier title url priorityLabel updatedAt state { name type } assignee { name } labels { nodes { name } } team { key }'

export const QUERIES = {
  issues: `query Issues($filter: IssueFilter, $first: Int, $after: String) { issues(filter: $filter, first: $first, after: $after, orderBy: updatedAt) { nodes { ${ISSUE_FIELDS} } pageInfo { hasNextPage endCursor } } }`,
  issue: `query Issue($id: String!) { issue(id: $id) { ${ISSUE_FIELDS} description } }`,
  teams: 'query Teams { teams(first: 100) { nodes { id key name } } }',
  issueCreate: 'mutation IssueCreate($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { identifier url } } }',
}

async function graphql(truto, accountId, name, variables, { idempotencyKey } = {}) {
  const answer = await truto.post(
    PATH,
    { query: QUERIES[name], variables },
    { query: { integrated_account_id: accountId }, idempotencyKey, safeToRepeat: name !== 'issueCreate' }
  )
  // Truto's Custom API may wrap the app's answer in `result`.
  const body = answer && typeof answer === 'object' && 'result' in answer && !('data' in answer) ? answer.result : answer
  if (body?.errors?.length) {
    const message = body.errors.map((e) => e.message).join('; ')
    throw new TrutoApiError(400, 'POST', PATH, { message, errors: body.errors, truto_is_remote_error: true }, { accountId })
  }
  return body?.data || {}
}

const toIssue = (i) => ({
  key: i.identifier,
  title: i.title,
  status: i.state?.name || null,
  priority: i.priorityLabel || null,
  assignee: i.assignee?.name || null,
  labels: (i.labels?.nodes || []).map((l) => l.name),
  url: i.url || null,
  updated: i.updatedAt || null,
})

export async function searchIssues(truto, accountId, { text, label, openOnly = true, teamKey } = {}, { max = 50 } = {}) {
  const filter = {}
  if (openOnly) filter.state = { type: { nin: ['completed', 'canceled'] } }
  if (label) filter.labels = { name: { eqIgnoreCase: label } }
  if (teamKey) filter.team = { key: { eq: teamKey } }
  if (text) filter.or = [{ title: { containsIgnoreCase: text } }, { description: { containsIgnoreCase: text } }]
  const issues = []
  let after = null
  let more = false
  do {
    const data = await graphql(truto, accountId, 'issues', { filter, first: 50, after })
    issues.push(...(data.issues?.nodes || []).map(toIssue))
    more = Boolean(data.issues?.pageInfo?.hasNextPage)
    after = data.issues?.pageInfo?.endCursor || null
  } while (more && after && issues.length < max)
  return { issues: issues.slice(0, max), more: more || issues.length > max }
}

// Linear's issue(id:) takes the identifier ("ATL-12") as well as the id.
export async function getIssue(truto, accountId, key) {
  const data = await graphql(truto, accountId, 'issue', { id: key })
  if (!data.issue) throw new TrutoApiError(404, 'POST', PATH, { message: `Issue ${key} not found`, truto_is_remote_error: true }, { accountId })
  return { ...toIssue(data.issue), description: data.issue.description || '' }
}

export async function listTeams(truto, accountId) {
  const data = await graphql(truto, accountId, 'teams', {})
  return (data.teams?.nodes || []).map((t) => ({ id: t.id, key: t.key, name: t.name }))
}

export async function createIssue(truto, accountId, { teamId, title, description }, idempotencyKey) {
  const data = await graphql(truto, accountId, 'issueCreate', { input: { teamId, title, description } }, { idempotencyKey })
  if (!data.issueCreate?.success) throw new TrutoApiError(400, 'POST', PATH, { message: 'Linear did not create the issue', truto_is_remote_error: true }, { accountId })
  return { key: data.issueCreate.issue.identifier, url: data.issueCreate.issue.url }
}
