// `npm run demo`: the app with sample data and no Truto account. A stand-in
// for the Truto API (the one the tests use) serves a founder's HubSpot,
// Gmail and Google Calendar. Disconnect deletes a sample account from the
// stand-in; Connect puts it back without Truto Link, since the demo has no
// real apps to sign in to. Use `npm run dev` with your own Truto team for real accounts.
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startFakeTruto, VALID_TOKEN } from '../test/fake-truto.mjs'
import { TENANT_ID } from '../test/seed.mjs'
import { startDev } from './serve.mjs'

const fake = await startFakeTruto()
const dir = await mkdtemp(join(tmpdir(), 'ai-native-crm-demo-'))
await startDev({
  label: 'AI-native CRM demo, with sample data',
  port: Number(process.env.PORT) || 3000,
  apiPort: Number(process.env.API_PORT) || 3001,
  config: {
    token: VALID_TOKEN,
    apiUrl: fake.url,
    tenantId: TENANT_ID,
    dataFile: join(dir, 'crm.json'),
    demo: true,
    restoreDemoAccount: (integration) => fake.restore(integration),
  },
})
