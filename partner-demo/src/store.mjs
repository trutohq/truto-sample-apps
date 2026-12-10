// The app's own record of the demo user's connected accounts, kept in a
// local JSON file (a real app would use its database). Each entry:
// { id, integration, label, status, updated_at }.
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

export function createStore(file) {
  let cache
  let seenEvents = new Set()

  async function load() {
    if (cache) return cache
    try {
      const saved = JSON.parse(await readFile(file, 'utf8'))
      cache = saved.accounts || {}
      seenEvents = new Set(saved.seen_events || [])
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error(`Could not read ${file}: ${error.message}`)
      cache = {}
    }
    return cache
  }

  async function save() {
    await mkdir(dirname(file), { recursive: true })
    // Keep the last 500 event ids: enough to drop a retried delivery.
    const seen = [...seenEvents].slice(-500)
    await writeFile(file, JSON.stringify({ accounts: cache, seen_events: seen }, null, 2) + '\n', { mode: 0o600 })
    await chmod(file, 0o600)
  }

  return {
    async list() {
      return Object.values(await load())
    },
    async upsert(account) {
      const accounts = await load()
      accounts[account.id] = { ...accounts[account.id], ...account }
      await save()
    },
    async remove(id) {
      const accounts = await load()
      delete accounts[id]
      await save()
    },
    // True the first time an event id is seen; false for a repeated delivery.
    async firstDelivery(eventId) {
      await load()
      if (seenEvents.has(eventId)) return false
      seenEvents.add(eventId)
      return true
    },
    save,
  }
}

// What the store keeps of an integrated account from the API or a webhook.
export function storedAccount(account, status = account.status) {
  return {
    id: account.id,
    integration: account.integration?.name || null,
    label: account.integration?.label || account.integration?.config?.label || account.integration?.name || 'App',
    status,
    updated_at: new Date().toISOString(),
  }
}
