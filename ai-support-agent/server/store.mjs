// What the app keeps between restarts, in a local JSON file only the
// computer's user can read (a real app would use its database): the replies
// it posted, or is posting, and the tickets handed to a person, by account and
// ticket. Of message text, it keeps only the last reply it posted on each
// ticket, so the Ticket page can show it; it keeps no draft.
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

const KINDS = ['posts', 'handed']

export function createStore(file) {
  let cache
  // Writes one after the other, so two saves never mix in the file.
  let saving = Promise.resolve()

  async function load() {
    if (cache) return cache
    try {
      const saved = JSON.parse(await readFile(file, 'utf8'))
      cache = Object.fromEntries(KINDS.map((k) => [k, saved[k] && typeof saved[k] === 'object' ? saved[k] : {}]))
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error(`Could not read ${file}: ${error.message}`)
      cache = Object.fromEntries(KINDS.map((k) => [k, {}]))
    }
    return cache
  }

  function save() {
    const text = JSON.stringify(cache) + '\n'
    saving = saving.then(async () => {
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, text, { mode: 0o600 })
      await chmod(file, 0o600)
    })
    return saving
  }

  async function get(kind, accountId, ticketId) {
    return (await load())[kind][accountId]?.[ticketId] || null
  }
  async function set(kind, accountId, ticketId, value) {
    const data = await load()
    data[kind][accountId] = { ...(data[kind][accountId] || {}) }
    if (value === null) delete data[kind][accountId][ticketId]
    else data[kind][accountId][ticketId] = value
    await save()
  }

  return {
    // A reply's state: { state: 'posting' | 'posted' | 'unconfirmed', lastMessageId, isPublic, at }.
    post: (accountId, ticketId) => get('posts', accountId, ticketId),
    setPost: (accountId, ticketId, value) => set('posts', accountId, ticketId, value),
    // A ticket handed to a person: { lastMessageId, at }.
    handed: (accountId, ticketId) => get('handed', accountId, ticketId),
    setHanded: (accountId, ticketId, value) => set('handed', accountId, ticketId, value),
    async all(accountId) {
      const data = await load()
      return { posts: { ...(data.posts[accountId] || {}) }, handed: { ...(data.handed[accountId] || {}) } }
    },
    // Disconnect: forget everything about the account.
    async forget(accountId) {
      const data = await load()
      if (!KINDS.some((k) => accountId in data[k])) return
      for (const k of KINDS) delete data[k][accountId]
      await save()
    },
  }
}
