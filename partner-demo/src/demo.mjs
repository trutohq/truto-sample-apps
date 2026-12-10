// Shared pieces of the demo's scripts.
import { chmod, readFile, rm, writeFile } from 'node:fs/promises'
import { loadConfig } from './config.mjs'
import { createTrutoClient } from './truto.mjs'

// Every MCP server the demo makes carries this name, so cleanup can find them
// even when the local file is gone.
export const DEMO_SERVER_NAME = 'truto-partner-demo'

export function setup({ env = process.env, fetchImpl = fetch } = {}) {
  const config = loadConfig(env)
  const truto = createTrutoClient({ token: config.token, apiUrl: config.apiUrl, fetchImpl })
  return { config, truto }
}

// The tenant's connected accounts: `GET /integrated-account?tenant_id=`.
export async function tenantAccounts(truto, tenantId) {
  return truto.listAll('/integrated-account', { tenant_id: tenantId })
}

export function accountLabel(account) {
  return account?.integration?.label || account?.integration?.name || 'unknown app'
}

// `.mcp-servers.json`: { [integrated_account_id]: { id, name, url, integration, expires_at } }.
// It holds bearer URLs, so only its owner may read it.
export async function readServers(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw new Error(`Could not read ${file}: ${error.message}`)
  }
}

export async function writeServers(file, servers) {
  await writeFile(file, JSON.stringify(servers, null, 2) + '\n', { mode: 0o600 })
  // `mode` applies only when the file is new; set it on an existing file too.
  await chmod(file, 0o600)
}

export async function removeServersFile(file) {
  await rm(file, { force: true })
}

// Runs a script's main(), printing a plain message and exiting 1 on failure.
export async function run(main) {
  try {
    await main()
  } catch (error) {
    console.error(`\n✗ ${error.message}`)
    process.exitCode = 1
  }
}
