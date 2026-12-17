// What the app keeps between restarts, in a local JSON file only the
// computer's user can read (a real app would use its database). Everything
// is keyed by meeting: "<calendar account id>:<event id>".
// - transcripts: { text, source, name, savedAt }
// - picks: the deal the user picked, { dealId, crmAccountId }
// - proposals: the summary and proposed changes, with the CRM account they are for
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

const SECTIONS = ['transcripts', 'picks', 'proposals']

export function createStore(file) {
  let cache

  async function load() {
    if (cache) return cache
    let saved = {}
    try {
      saved = JSON.parse(await readFile(file, 'utf8'))
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error(`Could not read ${file}: ${error.message}`)
    }
    cache = Object.fromEntries(SECTIONS.map((s) => [s, saved?.[s] && typeof saved[s] === 'object' ? saved[s] : {}]))
    return cache
  }

  async function save() {
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, JSON.stringify(cache) + '\n', { mode: 0o600 })
    await chmod(file, 0o600)
  }

  return {
    async get(section, key) {
      return (await load())[section][key] ?? null
    },
    async all(section) {
      return { ...(await load())[section] }
    },
    async set(section, key, value) {
      const data = await load()
      if (value === null || value === undefined) delete data[section][key]
      else data[section][key] = value
      await save()
    },
    // Disconnect: forget all the app kept for a calendar account (its
    // meetings) or a CRM account (deals picked and proposals for it).
    async forget(accountId) {
      const data = await load()
      let changed = false
      for (const section of SECTIONS) {
        for (const [key, value] of Object.entries(data[section])) {
          if (key.startsWith(`${accountId}:`) || value?.crmAccountId === accountId) {
            delete data[section][key]
            changed = true
          }
        }
      }
      if (changed) await save()
    },
  }
}
