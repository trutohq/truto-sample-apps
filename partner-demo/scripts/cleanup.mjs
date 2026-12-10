// Removes the MCP servers the demo made. The connected accounts stay.
import { pathToFileURL } from 'node:url'
import {
  DEMO_SERVER_NAME,
  readServers,
  removeServersFile,
  run,
  setup,
  tenantAccounts,
} from '../src/demo.mjs'
import { TrutoApiError } from '../src/truto.mjs'

export async function main(deps = {}) {
  const { config, truto } = setup(deps)
  const log = deps.log || console.log
  const saved = await readServers(config.serversFile)
  const accounts = await tenantAccounts(truto, config.tenantId)
  const accountIds = new Set([...accounts.map((a) => a.id), ...Object.keys(saved)])
  let deleted = 0
  for (const accountId of accountIds) {
    let existing
    try {
      existing = await truto.listAll(`/integrated-account/${accountId}/mcp`)
    } catch (error) {
      // An account deleted since: its servers went with it.
      if (error instanceof TrutoApiError && error.status === 404) continue
      throw error
    }
    const ids = existing
      .filter((s) => s.name === DEMO_SERVER_NAME || s.id === saved[accountId]?.id)
      .map((s) => s.id)
    for (const id of ids) {
      await truto.delete(`/integrated-account/${accountId}/mcp/${id}`)
      deleted++
    }
  }
  await removeServersFile(config.serversFile)
  log(`Deleted ${deleted} MCP server(s) and ${config.serversFile}. The connected accounts are still there.`)
  return deleted
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) run(() => main())
