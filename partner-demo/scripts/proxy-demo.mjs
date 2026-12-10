// Step 3: read each account's data through the Proxy API.
import { pathToFileURL } from 'node:url'
import { accountLabel, run, setup, tenantAccounts } from '../src/demo.mjs'

// Resources worth showing first, when the account has them. Any other app
// still works: its first list resources are shown instead.
export const PREFERRED_RESOURCES = ['contacts', 'companies', 'deals', 'customers', 'invoices', 'accounts']
const PER_ACCOUNT = 2
const RECORDS = 5

export function pickListResources(capabilities, count = PER_ACCOUNT) {
  const listable = (capabilities?.proxy || [])
    .filter((r) => (r.methods || []).some((m) => m.method === 'list'))
    .map((r) => r.resource)
  const preferred = PREFERRED_RESOURCES.filter((name) => listable.includes(name))
  const rest = listable.filter((name) => !preferred.includes(name))
  return [...preferred, ...rest].slice(0, count)
}

export async function main(deps = {}) {
  const { config, truto } = setup(deps)
  const log = deps.log || console.log
  const accounts = await tenantAccounts(truto, config.tenantId)
  if (accounts.length === 0) {
    throw new Error(`No accounts yet for tenant "${config.tenantId}". Run \`npm run connect\` first.`)
  }
  const shown = {}
  for (const account of accounts) {
    const capabilities = await truto.get(`/integrated-account/${account.id}/capabilities`, { type: 'proxy' })
    const resources = pickListResources(capabilities)
    log(`\n${accountLabel(account)} (${account.id})`)
    if (resources.length === 0) {
      log('  This account has no Proxy API list methods to show.')
      continue
    }
    for (const resource of resources) {
      const page = await truto.get(`/proxy/${encodeURIComponent(resource)}`, {
        integrated_account_id: account.id,
        limit: RECORDS,
      })
      const records = (page?.result || []).slice(0, RECORDS)
      log(`  GET /proxy/${resource}: ${records.length} record(s)`)
      for (const record of records) log(`    ${JSON.stringify(record).slice(0, 160)}`)
      shown[`${account.id}:${resource}`] = records.length
    }
  }
  return shown
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) run(() => main())
