// Jira Cloud through Truto's Proxy API. Resources (Truto's Jira integration):
// search (JQL search), issues (get, create), projects (list, get with its
// issue types). Jira's descriptions are Atlassian Document Format (ADF).
const query = (accountId, extra = {}) => ({ integrated_account_id: accountId, ...extra })

const FIELDS = 'summary,status,priority,assignee,labels,issuetype,updated,project'

// JQL from the tool's plain inputs, so Claude never writes JQL itself.
export function buildJql({ text, label, openOnly = true, projectKey } = {}) {
  const quote = (s) => `"${String(s).replace(/["\\]/g, '\\$&')}"`
  const clauses = []
  if (projectKey) clauses.push(`project = ${quote(projectKey)}`)
  if (openOnly) clauses.push('statusCategory != Done')
  if (label) clauses.push(`labels = ${quote(label)}`)
  if (text) clauses.push(`text ~ ${quote(text)}`)
  // Jira's search needs a bounded query: one clause at least.
  if (!clauses.length) clauses.push('created >= -365d')
  return `${clauses.join(' AND ')} ORDER BY priority DESC, updated DESC`
}

const toIssue = (i) => ({
  key: i.key,
  title: i.fields?.summary || '',
  status: i.fields?.status?.name || null,
  priority: i.fields?.priority?.name || null,
  assignee: i.fields?.assignee?.displayName || null,
  labels: i.fields?.labels || [],
  type: i.fields?.issuetype?.name || null,
  updated: i.fields?.updated || null,
})

export async function searchIssues(truto, accountId, filters, { max = 50 } = {}) {
  const { items, more } = await truto.listPages('/proxy/search', query(accountId, { jql: buildJql(filters), fields: FIELDS, maxResults: 50 }), { max })
  return { issues: items.map(toIssue), more }
}

export async function getIssue(truto, accountId, key) {
  const i = await truto.get(`/proxy/issues/${encodeURIComponent(key)}`, query(accountId, { fields: `${FIELDS},description` }))
  return { ...toIssue(i), description: adfToText(i.fields?.description) }
}

export async function listProjects(truto, accountId) {
  const items = await truto.listAll('/proxy/projects', query(accountId), { max: 200 })
  return items.map((p) => ({ id: p.id, key: p.key, name: p.name }))
}

// A project with the issue types it takes ("Bug", "Task").
export async function getProject(truto, accountId, key) {
  const p = await truto.get(`/proxy/projects/${encodeURIComponent(key)}`, query(accountId))
  return { id: p.id, key: p.key, name: p.name, issueTypes: (p.issueTypes || []).filter((t) => !t.subtask).map((t) => t.name) }
}

export async function createIssue(truto, accountId, { projectKey, issueType, title, description }, idempotencyKey) {
  const created = await truto.post(
    '/proxy/issues',
    { fields: { project: { key: projectKey }, summary: title, issuetype: { name: issueType }, description: toAdf(description) } },
    { query: query(accountId), idempotencyKey }
  )
  return { key: created.key, id: created.id }
}

// Plain text to ADF: one paragraph per line.
export function toAdf(text) {
  const lines = String(text || '').split('\n')
  return {
    type: 'doc',
    version: 1,
    content: lines.map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })),
  }
}

export function adfToText(node) {
  if (!node) return ''
  if (typeof node === 'string') return node
  if (node.type === 'text') return node.text || ''
  const inner = (node.content || []).map(adfToText).join('')
  return node.type === 'paragraph' || node.type === 'heading' || node.type === 'listItem' ? `${inner}\n` : inner
}
