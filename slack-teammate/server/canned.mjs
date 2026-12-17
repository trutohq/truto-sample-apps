// The teammate's brain without an Anthropic key (and always in `npm run
// demo`): it knows the four examples, runs the same tools Claude would, and
// writes its answers from what they read. Anything else gets one sentence.
import { plainError } from './plainError.mjs'
import { plural, titleOf } from './text.mjs'
import { runReadTool, trackerLabel, WriteSetupError } from './tools.mjs'

export const NO_KEY = 'I can\'t answer that without an AI key. Try one of the examples.'

const clip = (s, n) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}
// Slack's <@U123> mentions and <url|label> links, as plain words. The
// teammate's own mention is left out: "<@bot> what's blocking?" reads as the question.
const plain = (text, ctx) =>
  String(text || '')
    .replace(/<@([A-Z0-9]+)>/g, (_, id) => (id === ctx.botUserId ? '' : `@${ctx.users?.[id] || id}`))
    .replace(/<([^|>]+)\|([^>]+)>/g, '$2')
    .replace(/\s+/g, ' ')
    .trim()

export function intentOf(text) {
  const t = String(text || '').toLowerCase()
  if (/summari[sz]e|summary|tl;?dr/.test(t)) return 'summary'
  if (/\b(file|log|open|raise)\b.*\b(bug|issue|ticket)\b|\bbug from\b/.test(t)) return 'file_bug'
  if (/block/.test(t)) return 'blockers'
  if (/\b(find|where is|where's|look for)\b|\bdoc(s|ument)?\b/.test(t)) return 'find_doc'
  return null
}

// "find the pricing doc" → "pricing"
export function docWords(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/<@[a-z0-9]+>|@teammate/g, ' ')
    .replace(/\b(please|can you|could you|find|where is|where's|look for|me|the|a|an|our|doc|docs|document|documents|file|for|on|in|about)\b/g, ' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const formatDay = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : null)

export function createCannedBrain() {
  async function respond({ conversation, text, ctx, hooks }) {
    const reads = []
    const actions = []
    const read = async (name, input) => {
      const out = await runReadTool(name, input, ctx)
      reads.push(out.read)
      hooks.onRead?.(out.read)
      return out
    }
    const answer = (t) => ({ text: t, reads, actions })
    conversation.notes = []
    conversation.updatedAt = Date.now()
    const intent = intentOf(text)
    if (!intent) return answer(NO_KEY)
    const needsThread = intent === 'summary' || intent === 'file_bug'
    if (needsThread && !ctx.slack) return answer('Connect Slack on the Connections page first.')
    if (needsThread && !ctx.thread) return answer('Pick a thread first, then ask again.')
    if ((intent === 'blockers' || intent === 'file_bug') && !ctx.tracker) return answer('Connect Jira or Linear on the Connections page first.')
    if (intent === 'find_doc' && !ctx.drive) return answer('Connect Google Drive on the Connections page first.')
    try {
      if (intent === 'blockers') {
        const { issues } = await read('search_issues', { label: 'blocker', open_only: true })
        const where = trackerLabel(ctx)
        if (!issues.length) return answer(`No open issue in ${where} is marked as a blocker.`)
        const lines = issues.map((i) => `• ${i.key} ${i.title} (${[i.priority, i.assignee || 'nobody assigned', i.status].filter(Boolean).join(', ')})`)
        return answer(`${issues.length} open issue${issues.length === 1 ? ' is' : 's are'} marked as blockers in ${where}:\n${lines.join('\n')}`)
      }
      if (intent === 'find_doc') {
        const words = docWords(text)
        if (!words) return answer('Say which doc to find, such as "find the pricing doc".')
        const { docs } = await read('search_docs', { text: words })
        if (!docs.length) return answer(`No doc in Google Drive mentions "${words}".`)
        const lines = docs.slice(0, 5).map((d) => `• ${d.name}${d.modified ? ` (changed ${formatDay(d.modified)})` : ''}${d.url ? `: ${d.url}` : ''}`)
        return answer(`I found ${plural(docs.length, 'doc')} for "${words}":\n${lines.join('\n')}`)
      }
      const { messages } = await read('read_slack_thread', {})
      if (!messages.length) return answer('That thread has no messages I can read.')
      const name = (m) => ctx.users?.[m.user] || m.user || 'someone'
      if (intent === 'summary') {
        const people = [...new Set(messages.map(name))]
        const first = messages[0]
        const last = messages[messages.length - 1]
        const parts = [`${plural(messages.length, 'message')} from ${people.join(', ')}.`, `${name(first)} started it: "${clip(plain(first.text, ctx), 200)}"`]
        if (messages.length > 1) parts.push(`The latest, from ${name(last)}: "${clip(plain(last.text, ctx), 200)}"`)
        return answer(parts.join('\n'))
      }
      // file_bug: the thread's first message is the title; the description quotes the thread.
      const where = ctx.channelName?.(ctx.thread.channel) || ctx.thread.channel
      const title = titleOf(plain(messages[0].text, ctx)) || 'Bug from Slack'
      const description = `From the Slack thread in #${where}:\n${messages.map((m) => `${name(m)}: ${clip(plain(m.text, ctx), 400)}`).join('\n')}`.slice(0, 3000)
      const action = await hooks.saveWrite('create_issue', { title, description })
      actions.push(action)
      // In Chat the reader is the one who confirms; in Slack someone else does.
      const when = action.where === 'Chat' ? 'It is filed once you press Confirm.' : 'It is filed after the person who runs the teammate confirms it.'
      return answer(`I wrote up the bug for ${action.target.label}. ${when}`)
    } catch (error) {
      if (error instanceof WriteSetupError) return answer(error.message)
      const app = intent === 'find_doc' ? 'Google Drive' : intent === 'blockers' ? trackerLabel(ctx) : reads.length ? trackerLabel(ctx) : 'Slack'
      return answer(plainError(error, app).error)
    }
  }
  return { respond, kind: 'canned' }
}
