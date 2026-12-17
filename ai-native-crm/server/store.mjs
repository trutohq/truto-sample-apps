// What the app keeps between restarts, in a local JSON file only the
// computer's user can read (a real app would use its database): the Gmail
// messages already read, by account, so Refresh reads only new ones.
// Each message keeps its headers and date, never its body.
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

export function createStore(file) {
  let cache

  async function load() {
    if (cache) return cache
    try {
      const saved = JSON.parse(await readFile(file, 'utf8'))
      cache = { messages: saved.messages && typeof saved.messages === 'object' ? saved.messages : {} }
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error(`Could not read ${file}: ${error.message}`)
      cache = { messages: {} }
    }
    return cache
  }

  async function save() {
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, JSON.stringify(cache) + '\n', { mode: 0o600 })
    await chmod(file, 0o600)
  }

  return {
    // The messages read before for one Gmail account: { [id]: message }.
    async messages(accountId) {
      return { ...((await load()).messages[accountId] || {}) }
    },
    async saveMessages(accountId, messages) {
      ;(await load()).messages[accountId] = messages
      await save()
    },
    // Disconnect: forget everything read from the account.
    async forget(accountId) {
      const data = await load()
      if (!(accountId in data.messages)) return
      delete data.messages[accountId]
      await save()
    },
  }
}
