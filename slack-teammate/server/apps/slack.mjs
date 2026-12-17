// Slack through Truto's Proxy API. Resources (Truto's Slack integration):
// conversations (conversations.list), conversation-history
// (conversations.history), conversation-replies (conversations.replies),
// chat (chat.postMessage), me (auth.test), users (users.list).
// The bot needs channels:read, channels:history, chat:write and users:read
// (groups:read and groups:history for private channels).
import { TrutoApiError } from '../truto.mjs'

const query = (accountId, extra = {}) => ({ integrated_account_id: accountId, ...extra })

// Slack answers HTTP 200 with { ok: false, error } when it refuses. Should
// Truto pass such an answer on as it is, this turns it into the same error a
// refused call gives, so every caller handles one kind.
function checked(answer, method, path, accountId) {
  if (answer && typeof answer === 'object' && answer.ok === false) {
    throw new TrutoApiError(400, method, path, { error: answer.error, message: answer.error, truto_is_remote_error: true }, { accountId })
  }
  return answer
}

// The same check for each page of a list: Truto's list answer is
// { result, next_cursor }, and a refusal passed on as it is may sit on the
// page or in `result`.
const pageCheck = (method, path, accountId) => (page) => {
  checked(page, method, path, accountId)
  if (page?.result && !Array.isArray(page.result)) checked(page.result, method, path, accountId)
}

// Slack's error name ("not_in_channel") in a refused call, if any.
export function slackCode(error) {
  if (!(error instanceof TrutoApiError)) return null
  const body = error.body && typeof error.body === 'object' ? error.body : {}
  if (typeof body.error === 'string' && /^[a-z_]+$/.test(body.error)) return body.error
  return error.message.match(/\b(not_in_channel|channel_not_found|ratelimited|missing_scope|invalid_auth|thread_not_found)\b/)?.[1] || null
}

export async function listChannels(truto, accountId) {
  const path = '/proxy/conversations'
  const items = await truto.listAll(path, query(accountId, { types: 'public_channel,private_channel', exclude_archived: true, limit: 200 }), {
    max: 2000,
    check: pageCheck('GET', path, accountId),
  })
  return items.map((c) => ({ id: c.id, name: c.name, isMember: c.is_member !== false }))
}

export const toMessage = (m) => ({
  ts: m.ts,
  user: m.user || null,
  botId: m.bot_id || null,
  text: String(m.text || ''),
  threadTs: m.thread_ts || null,
  replyCount: Number(m.reply_count) || 0,
  latestReply: m.latest_reply || null,
})

// Messages in a channel since `oldest` (a Slack ts), newest first. Thread
// replies are not in it: their parent shows reply_count and latest_reply.
export async function readHistory(truto, accountId, channel, { oldest, limit = 200, max = 1000, retryRateLimit = true } = {}) {
  const path = '/proxy/conversation-history'
  const { items } = await truto.listPages(path, query(accountId, { channel, oldest, limit }), { max, retryRateLimit, check: pageCheck('GET', path, accountId) })
  return items.map(toMessage)
}

// A thread: the parent first, then the replies. `more` is true when the read
// stopped at `max` and the thread has more replies after the last one read.
export async function readThreadPage(truto, accountId, channel, ts, { oldest, limit = 200, max = 500, retryRateLimit = true } = {}) {
  const path = '/proxy/conversation-replies'
  const { items, more } = await truto.listPages(path, query(accountId, { channel, ts, oldest, limit }), { max, retryRateLimit, check: pageCheck('GET', path, accountId) })
  return { messages: items.map(toMessage), more }
}

export const readThread = async (...args) => (await readThreadPage(...args)).messages

// The bot's own user id: a message that mentions it has <@id> in its text.
export async function botUserId(truto, accountId) {
  const me = checked(await truto.get('/proxy/me', query(accountId)), 'GET', '/proxy/me', accountId)
  return me?.user_id || me?.id || null
}

export async function listUsers(truto, accountId) {
  const items = await truto.listAll('/proxy/users', query(accountId, { limit: 200 }), { max: 2000, check: pageCheck('GET', '/proxy/users', accountId) })
  return Object.fromEntries(items.map((u) => [u.id, u.real_name || u.profile?.real_name || u.name || u.id]))
}

// Only after the person confirmed (actions.mjs). The idempotency key makes a
// second try of the same confirm post one message, not two.
export async function postMessage(truto, accountId, { channel, text, threadTs }, idempotencyKey) {
  const path = '/proxy/chat'
  const answer = checked(
    await truto.post(path, { channel, text, ...(threadTs ? { thread_ts: threadTs } : {}) }, { query: query(accountId), idempotencyKey }),
    'POST',
    path,
    accountId
  )
  return { ts: answer?.ts || answer?.message?.ts || null, channel: answer?.channel || channel }
}
