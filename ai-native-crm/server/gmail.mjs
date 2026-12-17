// Gmail through Truto's Proxy API (truto.one/integrations/detail/gmail):
// - messages, list: takes `q` in Gmail's search syntax, answers ids and threadIds only.
// - messages, get: `format=metadata` answers the headers and the date, no body.
// - oauth_user_info, list: the signed-in user's own email address.
// On Truto's free plan, each Gmail list and each get counts as one call, so
// the app reads each message once and keeps it (server/store.mjs).

// The last 30 days, without the tabs that are mostly newsletters and alerts.
export const GMAIL_QUERY = 'newer_than:30d -category:promotions -category:social -category:updates -category:forums'
export const WINDOW_DAYS = 30
// The most message ids one Refresh lists. When the list stops here, the read
// covers less than 30 days, and the app says from which date.
export const MAX_MESSAGES = 300
// How many messages are read at once.
const PARALLEL = 5

const DAY = 86_400_000

// "Ana Ruiz <ana@x.com>, bo@y.com" → [{ name: 'Ana Ruiz', email: 'ana@x.com' }, { name: null, email: 'bo@y.com' }]
export function parseAddresses(header) {
  const out = []
  const text = String(header || '')
  const re = /(?:"?([^"<>,]*?)"?\s*<([^<>\s]+@[^<>\s]+)>)|([^\s<>,;"]+@[^\s<>,;"]+)/g
  for (const m of text.matchAll(re)) {
    const email = (m[2] || m[3]).toLowerCase().replace(/^mailto:/, '')
    const name = m[1]?.trim() || null
    out.push({ name: name && !name.includes('@') ? name : null, email })
  }
  return out
}

// A Gmail message as the app keeps it: { id, threadId, at, subject, from, to, sent }.
// `sent`: Gmail's SENT label, which marks the founder's own mail whatever
// address it went out from (a "send as" alias included).
export function readGmailMessage(message) {
  const headers = new Map((message?.payload?.headers || []).map((h) => [String(h.name).toLowerCase(), h.value]))
  const internal = Number(message?.internalDate)
  const at = Number.isFinite(internal) && internal > 0 ? new Date(internal).toISOString() : headers.get('date') ? new Date(headers.get('date')).toISOString() : null
  return {
    id: String(message?.id ?? ''),
    threadId: message?.threadId ? String(message.threadId) : null,
    at,
    subject: headers.get('subject') || '(no subject)',
    from: parseAddresses(headers.get('from'))[0] || null,
    to: [...parseAddresses(headers.get('to')), ...parseAddresses(headers.get('cc'))],
    sent: Array.isArray(message?.labelIds) && message.labelIds.includes('SENT'),
  }
}

// The founder's own address, from the account's user info.
export async function readOwnerEmail(truto, accountId) {
  const info = await truto.get('/proxy/oauth_user_info', { integrated_account_id: accountId })
  const first = Array.isArray(info?.result) ? info.result[0] : info
  return typeof first?.email === 'string' ? first.email.toLowerCase() : null
}

// Lists the last 30 days of message ids and reads only the ones not in
// `known` (the messages read before). Answers { messages, windowStart, newCount }:
// `messages` holds every listed message by id, and `windowStart` is the
// oldest date the read covers.
export async function readRecentMessages(truto, accountId, known = {}, { now = Date.now(), max = MAX_MESSAGES } = {}) {
  const { items, more } = await truto.listPages('/proxy/messages', { integrated_account_id: accountId, q: GMAIL_QUERY }, { max })
  const listed = items.map((m) => String(m.id)).filter(Boolean)
  const toRead = listed.filter((id) => !known[id])
  const read = {}
  for (let i = 0; i < toRead.length; i += PARALLEL) {
    const batch = toRead.slice(i, i + PARALLEL)
    const answers = await Promise.all(
      batch.map((id) => truto.get(`/proxy/messages/${encodeURIComponent(id)}`, { integrated_account_id: accountId, format: 'metadata' }))
    )
    for (const answer of answers) {
      const message = readGmailMessage(answer)
      if (message.id) read[message.id] = message
    }
  }
  const messages = {}
  for (const id of listed) {
    const message = read[id] || known[id]
    if (message) messages[id] = message
  }
  const fullWindow = new Date(now - WINDOW_DAYS * DAY).toISOString()
  // The list stopped early: the read covers back to the oldest message it has.
  const dates = Object.values(messages).map((m) => m.at).filter(Boolean).sort()
  const windowStart = more && dates.length ? dates[0] : fullWindow
  return { messages, windowStart, newCount: toRead.length }
}
