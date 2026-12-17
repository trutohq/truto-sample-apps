// What the teammate keeps between restarts, in a local JSON file only the
// computer's user can read (a real app would use its database):
// - activity: what it read and did, newest first (the Activity page);
// - actions: the writes waiting for a confirm, and how each one ended;
// - conversations: each chat's turns with Claude, which only ever grow;
// - slack: per Slack account, what the listener has seen already.
// It never keeps a token or a key. It does keep what the teammate read for
// Claude (Slack threads, issues, and up to 8,000 characters of each doc it
// opened), inside the conversations.
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

export const MAX_ACTIVITY = 500
export const MAX_CONVERSATIONS = 100

const empty = () => ({ activity: [], actions: {}, conversations: {}, slack: {} })

export function createStore(file) {
  let cache
  let writing = Promise.resolve()

  async function load() {
    if (cache) return cache
    try {
      const saved = JSON.parse(await readFile(file, 'utf8'))
      cache = { ...empty(), ...(saved && typeof saved === 'object' ? saved : {}) }
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error(`Could not read ${file}: ${error.message}`)
      cache = empty()
    }
    return cache
  }

  // One write at a time, so two changes never overwrite each other.
  function save() {
    writing = writing.then(async () => {
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, JSON.stringify(cache) + '\n', { mode: 0o600 })
      await chmod(file, 0o600)
    })
    return writing
  }

  return {
    load,
    // Runs `change` on the data, then saves it. Answers what `change` answers.
    async update(change) {
      const data = await load()
      const out = await change(data)
      if (data.activity.length > MAX_ACTIVITY) data.activity.length = MAX_ACTIVITY
      const ids = Object.keys(data.conversations)
      if (ids.length > MAX_CONVERSATIONS) {
        ids
          .sort((a, b) => (data.conversations[a].updatedAt || 0) - (data.conversations[b].updatedAt || 0))
          .slice(0, ids.length - MAX_CONVERSATIONS)
          .forEach((id) => delete data.conversations[id])
      }
      await save()
      return out
    },
  }
}
