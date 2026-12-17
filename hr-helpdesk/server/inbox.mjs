// The HR inbox: the questions the helpdesk sent to HR, in a JSON file on
// this server (.data/, which git ignores). It holds names and questions, so
// it never goes in a log or in git.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'

export function createInbox(file, { now = () => Date.now() } = {}) {
  let items = null
  let writing = Promise.resolve()

  async function load() {
    if (items) return items
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8'))
      items = Array.isArray(parsed?.items) ? parsed.items : []
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      items = []
    }
    return items
  }

  // Writes one after the other, through a temporary file, so a crash never leaves half a file.
  function save() {
    writing = writing.then(async () => {
      await mkdir(dirname(file), { recursive: true })
      const tmp = `${file}.${process.pid}.tmp`
      await writeFile(tmp, JSON.stringify({ items }, null, 2), { mode: 0o600 })
      await rename(tmp, file)
    })
    return writing
  }

  return {
    // Newest first.
    async list() {
      return [...(await load())].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    },
    async add({ employeeId, employeeName, question, reason, summary = '' }) {
      await load()
      const item = { id: randomUUID(), at: new Date(now()).toISOString(), employeeId, employeeName, question, reason, summary }
      items.push(item)
      await save()
      return item
    },
  }
}
