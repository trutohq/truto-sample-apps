// Small text helpers the server shares: Slack's markup as plain words, a
// count with its noun, and a short title.

// "1 reply", "2 replies"; "1 message", "3 messages".
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// Slack's <@U123> mentions and <url|label> links, as plain words. The
// teammate itself is @teammate; other people are @ and their name, when known.
export function slackPlain(text, { users = {}, botUserId = null } = {}) {
  return String(text || '')
    .replace(/<@([A-Z0-9]+)>/g, (_, id) => (id === botUserId ? '@teammate' : `@${users[id] || id}`))
    .replace(/<([^|>]+)\|([^>]+)>/g, '$2')
    .replace(/\s+/g, ' ')
    .trim()
}

// The first sentence, cut at the last word break before `n` characters.
// A short opener ("Hi team.", "e.g.") is skipped for the sentence after it.
export function titleOf(s, n = 80) {
  let t = String(s || '').replace(/\s+/g, ' ').trim()
  let sentence = t.match(/^.+?[.!?](?=\s|$)/)?.[0] || t
  while (sentence.length < t.length && (sentence.length < 15 || sentence.split(' ').length <= 3)) {
    t = t.slice(sentence.length).trim()
    sentence = t.match(/^.+?[.!?](?=\s|$)/)?.[0] || t
  }
  if (sentence.length <= n) return sentence
  const cut = sentence.slice(0, n - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > n / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:–-]+$/, '')}…`
}
