// `npm run demo`: Chasewell with sample data and no accounts. A stand-in for
// the Truto API (the one the tests use) serves Northwind Dental's HubSpot
// and QuickBooks data. Connect buttons open Truto's real Connect UI, so they
// do not work here: use `npm run dev` with your own Truto team for that.
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startFakeTruto, VALID_TOKEN } from '../test/fake-truto.mjs'
import { startDev } from './serve.mjs'

const fake = await startFakeTruto()
const dir = await mkdtemp(join(tmpdir(), 'chasewell-demo-'))
await startDev({
  label: 'Chasewell demo, with sample data',
  port: Number(process.env.PORT) || 3000,
  apiPort: Number(process.env.API_PORT) || 3001,
  config: {
    token: VALID_TOKEN,
    apiUrl: fake.url,
    tenantId: 'northwind-dental',
    businessName: 'Northwind Dental',
    webhookSecret: 'demo',
    dataFile: join(dir, 'accounts.json'),
    // The pages say "demo" only when this is set.
    demo: true,
  },
})
