// What Zendesk and Intercom have in common, once read: plain text from their
// HTML, safe links, the limits on what the app reads and sends to Claude, and
// the articles that fit a ticket best.

// The most the app reads from one help desk. Past this, the page says the
// list was cut. The newest tickets come first, so the cut drops the oldest.
export const MAX_TICKETS = 500
export const MAX_ARTICLES = 1000

// What goes to Claude for one draft, at most: the 8 articles that fit best,
// each cut to 3,000 characters, and the newest messages that fit in 12,000.
export const ARTICLES_PER_DRAFT = 8
export const MAX_ARTICLE_CHARS = 3000
export const MAX_MESSAGE_CHARS = 4000
export const MAX_CONVERSATION_CHARS = 12000

// The longest reply the app posts.
export const MAX_REPLY_LENGTH = 10000

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" }

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+|#39);/gi, (whole, name) => {
    const lower = name.toLowerCase()
    if (lower.startsWith('#x')) return codePoint(parseInt(lower.slice(2), 16), whole)
    if (lower.startsWith('#')) return codePoint(parseInt(lower.slice(1), 10), whole)
    return ENTITIES[lower] ?? whole
  })
}

function codePoint(n, fallback) {
  try {
    return Number.isFinite(n) && n > 0 ? String.fromCodePoint(n) : fallback
  } catch {
    return fallback
  }
}

// HTML from a help desk (an article, or a message a customer wrote) as plain
// text. Scripts and styles go with their content; every other tag goes and
// its text stays. The pages show the result as text only, so a "<script>" a
// customer typed shows as those characters and never runs.
export function htmlToText(html) {
  if (typeof html !== 'string' || !html) return ''
  const text = html
    .replace(/<(script|style|head|template|iframe|object|noscript)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(script|style|iframe)\b[^>]*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|h[1-6]|ul|ol|blockquote|pre|table)\s*>/gi, '\n\n')
    .replace(/<\/(li|tr)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
  return tidy(decodeEntities(text))
}

// Trims each line and keeps at most one empty line in a row.
export function tidy(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t ]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// Only http and https links reach the page: a "javascript:" link from a help
// desk is dropped.
export function safeLink(url) {
  if (typeof url !== 'string' || !url) return null
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null
  } catch {
    return null
  }
}

export function clip(text, max) {
  const value = String(text || '')
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value
}

// Like clip, but cuts at the last word break that fits, for a heading.
export function clipWords(text, max) {
  const value = String(text || '')
  if (value.length <= max) return value
  const cut = value.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}

// The newest messages whose text fits in `maxChars`, oldest first. Each
// message is cut to MAX_MESSAGE_CHARS first. `dropped` counts the older
// messages left out.
export function clipConversation(messages, maxChars = MAX_CONVERSATION_CHARS) {
  const kept = []
  let used = 0
  for (let i = messages.length - 1; i >= 0; i--) {
    const text = clip(messages[i].text, MAX_MESSAGE_CHARS)
    if (kept.length && used + text.length > maxChars) break
    const fitted = kept.length ? text : clip(text, maxChars)
    kept.unshift({ ...messages[i], text: fitted })
    used += fitted.length
  }
  return { messages: kept, dropped: messages.length - kept.length }
}

const STOP_WORDS = new Set(
  'the and for you your our are was were this that with have has had not but can cant how what when where why who will would could should from into about there their them they then than just also any all its it\'s does did doing been being get got out too very more most some such only own same over under again here hi hello thanks thank please regards best dear team help need want'.split(
    ' '
  )
)

export function words(text) {
  return new Set(
    String(text || '')
      .toLowerCase()
      .match(/[a-z0-9]+(?:'[a-z]+)?/g)
      ?.filter((w) => w.length >= 3 && !STOP_WORDS.has(w)) || []
  )
}

// The articles that share the most words with the ticket, best first. A word
// in the title counts three times. Articles that share no word are left out.
export function pickArticles(articles, ticketText, n = ARTICLES_PER_DRAFT) {
  const wanted = words(ticketText)
  if (!wanted.size) return []
  return articles
    .map((article) => {
      const title = words(article.title)
      const body = words(article.text)
      let score = 0
      for (const w of wanted) score += (title.has(w) ? 3 : 0) + (body.has(w) ? 1 : 0)
      return { article, score }
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .map((x) => ({ ...x.article, score: x.score }))
}

// The text the articles are matched against: the subject and what the customer wrote.
export function ticketText(ticket, messages) {
  return [ticket.subject, ...messages.filter((m) => m.author.role === 'customer').map((m) => m.text)].join('\n')
}

export const toIso = (value) => {
  if (value === null || value === undefined || value === '') return null
  const ms = typeof value === 'number' ? (value < 1e12 ? value * 1000 : value) : Date.parse(value)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}
