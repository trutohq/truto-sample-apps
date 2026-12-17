// `npm run demo`: the helpdesk with a made-up company, no Truto account and
// no AI key. A stand-in for the Truto API (the one the tests use) serves
// BambooHR and Google Drive, and canned answers stand in for the AI.
// Disconnect deletes a sample account from the stand-in; Connect puts it back
// without Truto Link. Nothing is ever sent to a real app.
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startFakeTruto, VALID_TOKEN } from '../test/fake-truto.mjs'
import { TENANT_ID } from '../test/seed.mjs'
import { startDev } from './serve.mjs'

const fake = await startFakeTruto()
const dir = await mkdtemp(join(tmpdir(), 'hr-helpdesk-demo-'))
await startDev({
  label: 'HR helpdesk demo, with a sample company and canned answers',
  port: Number(process.env.PORT) || 3000,
  apiPort: Number(process.env.API_PORT) || 3001,
  config: {
    token: VALID_TOKEN,
    apiUrl: fake.url,
    tenantId: TENANT_ID,
    dataFile: join(dir, 'inbox.json'),
    demo: true,
    restoreDemoAccount: (integration) => fake.restore(integration),
  },
})
