// Step 2: list the sample client's connected accounts.
import { pathToFileURL } from 'node:url'
import { accountLabel, run, setup, tenantAccounts } from '../src/demo.mjs'

export async function main(deps = {}) {
  const { config, truto } = setup(deps)
  const log = deps.log || console.log
  const accounts = await tenantAccounts(truto, config.tenantId)
  if (accounts.length === 0) {
    log(`No accounts yet for tenant "${config.tenantId}". Run \`npm run connect\` and open the link.`)
    return accounts
  }
  log(`Accounts of tenant "${config.tenantId}":\n`)
  for (const account of accounts) {
    log(`  ${accountLabel(account).padEnd(14)} ${String(account.status).padEnd(16)} ${account.id}`)
  }
  return accounts
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) run(() => main())
