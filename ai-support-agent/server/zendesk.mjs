// Zendesk through Truto's Proxy API: open tickets, their comments, Help
// Center articles, and a reply as a comment. The resource names are those of
// Truto's Zendesk integration (truto.one/integrations/detail/zendesk); the
// shapes are Zendesk's own (developer.zendesk.com/api-reference).
import { htmlToText, MAX_ARTICLES, MAX_TICKETS, safeLink, tidy, toIso } from './helpdesk.mjs'

export const APP = 'zendesk'
export const LABEL = 'Zendesk'

// Open tickets come from Zendesk's search, which filters and sorts on
// Zendesk's side: a plain ticket list starts with the oldest tickets, solved
// ones included, so the open ones could fall past the app's limit.
// "status<pending" keeps New and Open, and leaves out Pending, On-hold,
// Solved and Closed (developer.zendesk.com/api-reference/ticketing/ticket-management/search,
// "status<pending"; sort_by and sort_order on the same page).
export const OPEN_TICKETS_QUERY = 'type:ticket status<pending'

const asTicket = (t) => ({
  key: `${APP}:${t.id}`,
  app: APP,
  id: String(t.id),
  subject: tidy(t.subject || t.raw_subject || '') || '(no subject)',
  status: t.status,
  requesterId: t.requester_id ? String(t.requester_id) : null,
  customer: null,
  preview: tidy(t.description || '').slice(0, 200),
  updatedAt: toIso(t.updated_at),
  createdAt: toIso(t.created_at),
})

export async function readOpenTickets(truto, accountId, { max = MAX_TICKETS } = {}) {
  const { items, more } = await truto.listPages(
    '/proxy/search',
    { integrated_account_id: accountId, query: OPEN_TICKETS_QUERY, sort_by: 'updated_at', sort_order: 'desc' },
    { max }
  )
  // Search can answer other kinds of results; keep tickets only, and only open ones.
  const tickets = items.filter((t) => (!t.result_type || t.result_type === 'ticket') && (t.status === 'new' || t.status === 'open')).map(asTicket)
  return { tickets, capped: more }
}

// Help Center articles, published only. A Zendesk account without Help Center
// answers an error here, not an empty list: the caller reads it on its own.
export async function readArticles(truto, accountId, { max = MAX_ARTICLES } = {}) {
  const { items, more } = await truto.listPages('/proxy/help_center_articles', { integrated_account_id: accountId }, { max })
  const articles = items
    .filter((a) => a && a.draft !== true)
    .map((a) => ({ id: `${APP}-${a.id}`, title: tidy(a.title || '') || '(untitled)', text: htmlToText(a.body), url: safeLink(a.html_url) }))
  return { articles, capped: more }
}

// The ticket's comments, oldest first, as plain text. Private comments are
// internal notes. Names come from Zendesk's users, read once each.
export async function readConversation(truto, accountId, ticket, { users = new Map() } = {}) {
  const comments = await truto.listAll('/proxy/ticket_comments', { integrated_account_id: accountId, ticket_id: ticket.id })
  const ids = [...new Set([ticket.requesterId, ...comments.map((c) => (c.author_id ? String(c.author_id) : null))].filter(Boolean))]
  await Promise.all(
    ids
      .filter((id) => !users.has(`${accountId}:${id}`))
      .map(async (id) => {
        try {
          const answer = await truto.get(`/proxy/users/${encodeURIComponent(id)}`, { integrated_account_id: accountId })
          const user = answer?.user || answer
          users.set(`${accountId}:${id}`, { name: tidy(user?.name || '') || null, email: user?.email || null })
        } catch {
          // A deleted user: the message shows without a name.
          users.set(`${accountId}:${id}`, { name: null, email: null })
        }
      })
  )
  const person = (id) => users.get(`${accountId}:${id}`) || { name: null, email: null }
  const messages = comments
    .map((c) => {
      const author = c.author_id ? String(c.author_id) : null
      const customer = author && author === ticket.requesterId
      return {
        id: String(c.id),
        author: { name: (author && person(author).name) || (customer ? 'Customer' : 'Agent'), role: customer ? 'customer' : 'agent' },
        internal: c.public === false,
        at: toIso(c.created_at),
        // plain_body is Zendesk's own text version; html_body is HTML the customer's mail made.
        text: c.plain_body ? tidy(c.plain_body) : c.html_body ? htmlToText(c.html_body) : tidy(c.body),
      }
    })
    .filter((m) => m.text)
  const requester = ticket.requesterId ? person(ticket.requesterId) : null
  return { messages, customer: requester && (requester.name || requester.email) ? requester : null }
}

// A reply is a comment on the ticket: `public: false` makes it an internal
// note only agents see. Zendesk reads comment.body as plain text
// (ticket-comments reference, "body"), so the text goes as it is.
export async function postReply(truto, accountId, ticketId, { text, isPublic }, idempotencyKey) {
  await truto.patch(
    `/proxy/tickets/${encodeURIComponent(ticketId)}`,
    { ticket: { comment: { body: text, public: isPublic } } },
    { query: { integrated_account_id: accountId }, idempotencyKey }
  )
}
