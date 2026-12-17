// Intercom through Truto's Proxy API: open conversations, their messages,
// Help Center articles, and a reply as an admin. The resource names are those
// of Truto's Intercom integration (truto.one/integrations/detail/intercom);
// the shapes are Intercom's own (developers.intercom.com/docs/references/rest-api).
import { clipWords, htmlToText, MAX_ARTICLES, MAX_TICKETS, safeLink, tidy, toIso } from './helpdesk.mjs'

export const APP = 'intercom'
export const LABEL = 'Intercom'

// Open conversations come from Intercom's conversation search, which filters
// on state and sorts on Intercom's side: a plain list can start with closed
// conversations, so the open ones could fall past the app's limit.
// (developers.intercom.com/docs/references/rest-api/api.intercom.io/conversations/searchconversations:
// query { field, operator, value }, sort { field, order }.) Truto's catalog
// lists the search as list_all_intercom_conversation_search; how its query
// goes through the Proxy is to be confirmed by a call with a real account.
export const SEARCH_RESOURCE = '/proxy/conversation_search'
export const OPEN_SEARCH_QUERY = {
  'query[field]': 'state',
  'query[operator]': '=',
  'query[value]': 'open',
  'sort[field]': 'updated_at',
  'sort[order]': 'descending',
}

const CUSTOMER_TYPES = new Set(['user', 'lead', 'contact'])
const roleOf = (author) => (CUSTOMER_TYPES.has(author?.type) ? 'customer' : author?.type === 'bot' ? 'bot' : 'agent')

const asTicket = (c) => {
  const author = c.source?.author || {}
  const customer = CUSTOMER_TYPES.has(author.type) && (author.name || author.email) ? { name: tidy(author.name || '') || null, email: author.email || null } : null
  const first = htmlToText(c.source?.body)
  return {
    key: `${APP}:${c.id}`,
    app: APP,
    id: String(c.id),
    subject: tidy(c.title || htmlToText(c.source?.subject) || '') || clipWords(first.split('\n')[0], 80) || '(no subject)',
    status: c.state,
    requesterId: author.id ? String(author.id) : null,
    customer,
    preview: first.slice(0, 200),
    updatedAt: toIso(c.updated_at),
    createdAt: toIso(c.created_at),
  }
}

export async function readOpenTickets(truto, accountId, { max = MAX_TICKETS } = {}) {
  const { items, more } = await truto.listPages(SEARCH_RESOURCE, { integrated_account_id: accountId, ...OPEN_SEARCH_QUERY }, { max })
  return { tickets: items.filter((c) => c && c.state === 'open').map(asTicket), capped: more }
}

// Help Center articles, published only. A connection without access to
// articles answers 403: the caller reads it on its own.
export async function readArticles(truto, accountId, { max = MAX_ARTICLES } = {}) {
  const { items, more } = await truto.listPages('/proxy/articles', { integrated_account_id: accountId }, { max })
  const articles = items
    .filter((a) => a && (a.state === undefined || a.state === 'published'))
    .map((a) => ({ id: `${APP}-${a.id}`, title: tidy(a.title || '') || '(untitled)', text: htmlToText(a.body), url: safeLink(a.url) }))
  return { articles, capped: more }
}

// The first message (the conversation's source) and every part with text,
// oldest first, as plain text. Customers write HTML in Intercom: it is turned
// into text here, on the server, and the page shows it as text only.
export async function readConversation(truto, accountId, ticket) {
  const c = await truto.get(`/proxy/conversations/${encodeURIComponent(ticket.id)}`, { integrated_account_id: accountId })
  const source = c?.source || {}
  const parts = Array.isArray(c?.conversation_parts?.conversation_parts) ? c.conversation_parts.conversation_parts : []
  const messages = [
    { id: String(source.id || `source-${ticket.id}`), author: source.author, internal: false, at: c?.created_at, body: source.body },
    ...parts.map((p) => ({ id: String(p.id), author: p.author, internal: p.part_type === 'note', at: p.created_at, body: p.body })),
  ]
    .map((m) => ({
      id: m.id,
      author: { name: tidy(m.author?.name || '') || (roleOf(m.author) === 'customer' ? 'Customer' : 'Agent'), role: roleOf(m.author) },
      internal: m.internal,
      at: toIso(m.at),
      text: htmlToText(m.body),
    }))
    .filter((m) => m.text)
  const author = source.author || {}
  const customer = CUSTOMER_TYPES.has(author.type) && (author.name || author.email) ? { name: tidy(author.name || '') || null, email: author.email || null } : ticket.customer
  return { messages, customer }
}

// The admin the connection signed in as: replies go out as this admin.
export async function readAdminId(truto, accountId) {
  const answer = await truto.get('/proxy/me', { integrated_account_id: accountId })
  const me = Array.isArray(answer?.result) ? answer.result[0] : answer?.result || answer
  return me?.id ? String(me.id) : null
}

const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

// Intercom reads a reply's body as HTML. The draft is plain text: escape it,
// make each paragraph (split by an empty line) a <p>, and each line break in
// a paragraph a <br>.
export function textToHtml(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${p.split('\n').map(escapeHtml).join('<br>')}</p>`)
    .join('')
}

// A reply as the signed-in admin: message_type "note" is an internal note,
// "comment" a reply the customer sees (Intercom's "Reply to a conversation").
export async function postReply(truto, accountId, ticketId, { text, isPublic, adminId }, idempotencyKey) {
  await truto.post(
    '/proxy/conversations/reply',
    { message_type: isPublic ? 'comment' : 'note', type: 'admin', admin_id: adminId, body: textToHtml(text) },
    { query: { integrated_account_id: accountId, id: ticketId }, idempotencyKey }
  )
}
