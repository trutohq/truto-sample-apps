// Step 1: make a connect link for the sample client (the tenant).
import { pathToFileURL } from 'node:url'
import { run, setup } from '../src/demo.mjs'

export const CONNECT_PAGE = 'https://app.truto.one/connect-account'

export async function main(deps = {}) {
  const { config, truto } = setup(deps)
  const { link_token } = await truto.post('/link-token', { tenant_id: config.tenantId })
  const link = `${CONNECT_PAGE}?link_token=${encodeURIComponent(link_token)}`
  const log = deps.log || console.log
  log(`Connect link for tenant "${config.tenantId}" (valid for 7 days, used up by one connection):\n`)
  log(`  ${link}\n`)
  log('Open it, connect HubSpot, then run `npm run connect` again for a new link and connect QuickBooks.')
  return link
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) run(() => main())
