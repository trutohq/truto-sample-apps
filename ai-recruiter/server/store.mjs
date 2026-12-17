// What the app keeps between restarts, in a local JSON file only the
// computer's user can read (a real app would use its database):
// - each job's must-haves, which the recruiter writes in the app;
// - each applicant's scoring results, with the hash of what was scored, so an
//   applicant is scored again only when the profile or the must-haves change.
// Nothing else about an applicant is kept: no name, email or profile.
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

const empty = () => ({ mustHaves: {}, scores: {} })
const keyOf = (accountId, id) => `${accountId}:${id}`

export function createStore(file) {
  let cache

  async function load() {
    if (cache) return cache
    try {
      const saved = JSON.parse(await readFile(file, 'utf8'))
      cache = empty()
      if (saved.mustHaves && typeof saved.mustHaves === 'object') cache.mustHaves = saved.mustHaves
      if (saved.scores && typeof saved.scores === 'object') cache.scores = saved.scores
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error(`Could not read ${file}: ${error.message}`)
      cache = empty()
    }
    return cache
  }

  async function save() {
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, JSON.stringify(cache) + '\n', { mode: 0o600 })
    await chmod(file, 0o600)
  }

  return {
    async mustHaves(accountId, jobId) {
      return [...((await load()).mustHaves[keyOf(accountId, jobId)] || [])]
    },
    async saveMustHaves(accountId, jobId, list) {
      ;(await load()).mustHaves[keyOf(accountId, jobId)] = list
      await save()
    },
    // { hash, results, by, at }, or null.
    async score(accountId, applicationId) {
      return (await load()).scores[keyOf(accountId, applicationId)] || null
    },
    async saveScores(accountId, entries) {
      const data = await load()
      for (const [applicationId, entry] of entries) data.scores[keyOf(accountId, applicationId)] = entry
      await save()
    },
    // Disconnect: forget everything read from the account.
    async forget(accountId) {
      const data = await load()
      const prefix = `${accountId}:`
      let changed = false
      for (const part of [data.mustHaves, data.scores]) {
        for (const key of Object.keys(part)) {
          if (key.startsWith(prefix)) {
            delete part[key]
            changed = true
          }
        }
      }
      if (changed) await save()
    },
  }
}
