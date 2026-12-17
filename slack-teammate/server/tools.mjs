// The tools Claude (and the canned demo brain) can use. Reads run at once.
// Writes never run here: prepareWrite only works out what would be written
// and where, and the action waits for the person's Confirm (actions.mjs).
import * as drive from './apps/drive.mjs'
import * as jira from './apps/jira.mjs'
import * as linear from './apps/linear.mjs'
import * as slack from './apps/slack.mjs'

export const WRITE_TOOLS = new Set(['create_issue', 'post_slack_message'])

export const MAX_TITLE = 200
export const MAX_TEXT = 4000

const DEFINITIONS = {
  read_slack_thread: {
    description:
      'Read the Slack thread the person is asking about (the one they picked, or the one they mentioned the teammate in): every message, oldest first, with who wrote it.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  search_issues: {
    description:
      'Search the team\'s issue tracker (Jira or Linear, whichever is connected). Use label "blocker" for what blocks a launch. Returns at most 50 issues, highest priority first.',
    input_schema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Words to find in the title or description.' },
        label: { type: 'string', description: 'A label the issues must have, such as "blocker" or "launch".' },
        open_only: { type: 'boolean', description: 'Only issues not done yet. Defaults to true.' },
      },
      additionalProperties: false,
    },
  },
  get_issue: {
    description: 'Read one issue, with its description, by its key ("ATLAS-12" or "ATL-12").',
    input_schema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'], additionalProperties: false },
  },
  search_docs: {
    description: 'Search Google Drive for documents that contain these words. Returns the names, links and ids of at most 10 documents.',
    input_schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
  },
  read_doc: {
    description: 'Read the text of a Google Doc by the id search_docs gave.',
    input_schema: { type: 'object', properties: { file_id: { type: 'string' } }, required: ['file_id'], additionalProperties: false },
  },
  create_issue: {
    description:
      'File an issue in the team\'s tracker. It is not filed at once: the person who runs the teammate sees it and confirms first. Write a short title and a description that quotes what the thread says.',
    input_schema: {
      type: 'object',
      properties: { title: { type: 'string' }, description: { type: 'string' } },
      required: ['title', 'description'],
      additionalProperties: false,
    },
  },
  post_slack_message: {
    description: 'Post a message in the Slack thread the person is asking about. It is not posted at once: the person confirms first.',
    input_schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
  },
}

// The tools that work with what is connected now.
export function toolNames(ctx) {
  const names = []
  if (ctx.slack && ctx.thread) names.push('read_slack_thread', 'post_slack_message')
  if (ctx.tracker) names.push('search_issues', 'get_issue', 'create_issue')
  if (ctx.drive) names.push('search_docs', 'read_doc')
  return names
}

export const toolsFor = (ctx) => toolsNamed(toolNames(ctx))
export const toolsNamed = (names) => names.filter((name) => DEFINITIONS[name]).map((name) => ({ name, ...DEFINITIONS[name] }))

// Checks a tool's input against its schema. Answers a sentence, or null when it is fine.
export function validateInput(name, input) {
  const def = DEFINITIONS[name]
  if (!def) return `There is no tool named ${name}.`
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'The input must be an object.'
  const { properties, required = [] } = def.input_schema
  for (const key of Object.keys(input)) if (!(key in properties)) return `${key} is not an input of ${name}.`
  for (const key of required) if (typeof input[key] !== 'string' || !input[key].trim()) return `${key} is required.`
  for (const [key, spec] of Object.entries(properties)) {
    if (input[key] === undefined) continue
    if (spec.type === 'string' && typeof input[key] !== 'string') return `${key} must be text.`
    if (spec.type === 'boolean' && typeof input[key] !== 'boolean') return `${key} must be true or false.`
  }
  if (name === 'create_issue' && input.title.length > MAX_TITLE) return `title can have at most ${MAX_TITLE} characters.`
  for (const key of ['description', 'text']) if (typeof input[key] === 'string' && input[key].length > MAX_TEXT) return `${key} can have at most ${MAX_TEXT} characters.`
  return null
}

const userName = (ctx, id) => (id && ctx.users?.[id]) || id || 'someone'

// Runs a read tool. Answers { content: text for Claude, read: { app, what } for the Activity log }.
export async function runReadTool(name, input, ctx) {
  const { truto } = ctx
  if (name === 'read_slack_thread') {
    const { channel, ts } = ctx.thread
    // The listener passes the thread it just read; the Chat page's thread is read now.
    const messages = ctx.threadMessages || (await slack.readThread(truto, ctx.slack.id, channel, ts))
    const where = ctx.channelName?.(channel) || channel
    const lines = messages.map((m) => `${userName(ctx, m.user)}: ${m.text}`)
    const count = `${messages.length} ${messages.length === 1 ? 'message' : 'messages'}`
    return { content: `Thread in #${where}, ${count}:\n${lines.join('\n')}`, read: { app: 'Slack', what: `#${where} thread · ${count}` }, messages }
  }
  if (name === 'search_issues') {
    const filters = { text: input.text, label: input.label, openOnly: input.open_only !== false }
    const { issues, more } =
      ctx.tracker.app === 'jira'
        ? await jira.searchIssues(truto, ctx.tracker.account.id, { ...filters, projectKey: ctx.config.jiraProjectKey })
        : await linear.searchIssues(truto, ctx.tracker.account.id, { ...filters, teamKey: ctx.config.linearTeamKey })
    const label = trackerLabel(ctx)
    return {
      content: JSON.stringify({ tracker: label, count: issues.length, more, issues }),
      read: { app: label, what: `${issues.length} issue${issues.length === 1 ? '' : 's'}` },
      issues,
    }
  }
  if (name === 'get_issue') {
    const issue =
      ctx.tracker.app === 'jira' ? await jira.getIssue(truto, ctx.tracker.account.id, input.key) : await linear.getIssue(truto, ctx.tracker.account.id, input.key)
    return { content: JSON.stringify(issue), read: { app: trackerLabel(ctx), what: issue.key }, issue }
  }
  if (name === 'search_docs') {
    const { docs } = await drive.searchDocs(truto, ctx.drive.id, input.text)
    return { content: JSON.stringify({ count: docs.length, docs }), read: { app: 'Google Drive', what: `${docs.length} doc${docs.length === 1 ? '' : 's'}` }, docs }
  }
  if (name === 'read_doc') {
    const { text, cut } = await drive.readDoc(truto, ctx.drive.id, input.file_id)
    return { content: cut ? `${text}\n[The document goes on; this is its first part.]` : text, read: { app: 'Google Drive', what: 'one doc' } }
  }
  throw new Error(`${name} is not a read tool`)
}

export const trackerLabel = (ctx) => (ctx.tracker?.app === 'linear' ? 'Linear' : 'Jira')

// Works out where a write goes, without writing. The confirm box shows `target.label`.
export async function prepareWrite(name, input, ctx) {
  const { truto, config } = ctx
  if (name === 'post_slack_message') {
    const where = ctx.channelName?.(ctx.thread.channel) || ctx.thread.channel
    return {
      kind: 'post_message',
      input: { text: input.text.trim() },
      target: { app: 'Slack', accountId: ctx.slack.id, channel: ctx.thread.channel, threadTs: ctx.thread.ts, label: `Slack · #${where} thread` },
    }
  }
  const title = input.title.trim()
  const description = input.description.trim()
  if (ctx.tracker.app === 'jira') {
    const accountId = ctx.tracker.account.id
    const key = config.jiraProjectKey || (await jira.listProjects(truto, accountId))[0]?.key
    if (!key) throw new WriteSetupError('Jira has no project the teammate can file in. Make one in Jira, or set JIRA_PROJECT_KEY in the .env file.')
    let project
    try {
      project = await jira.getProject(truto, accountId, key)
    } catch (error) {
      if (error?.status === 404) throw new WriteSetupError(`Jira has no project ${key}. Check JIRA_PROJECT_KEY in the .env file.`)
      throw error
    }
    // A Bug where the project has the type, else a Task.
    const issueType = ['Bug', 'Task'].find((t) => project.issueTypes.includes(t)) || project.issueTypes[0]
    if (!issueType) throw new WriteSetupError(`Jira's project ${key} takes no issue types the teammate can use.`)
    return {
      kind: 'create_issue',
      input: { title, description },
      target: { app: 'Jira', accountId, projectKey: project.key, issueType, label: `Jira · ${project.key} · ${issueType}` },
    }
  }
  const accountId = ctx.tracker.account.id
  const teams = await linear.listTeams(truto, accountId)
  const team = config.linearTeamKey ? teams.find((t) => t.key === config.linearTeamKey) : teams[0]
  if (!team) {
    throw new WriteSetupError(config.linearTeamKey ? `Linear has no team ${config.linearTeamKey}. Check LINEAR_TEAM_KEY in the .env file.` : 'Linear has no team the teammate can file in.')
  }
  return { kind: 'create_issue', input: { title, description }, target: { app: 'Linear', accountId, teamId: team.id, teamKey: team.key, label: `Linear · ${team.key}` } }
}

// The write can't be set up (no project, a wrong key in .env): a sentence for the person.
export class WriteSetupError extends Error {}
