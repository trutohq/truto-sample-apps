// `npm run demo`: the app with sample data, no Truto account and no AI key.
// A stand-in for the Truto API (the one the tests use) serves a made-up
// support team's Zendesk and Intercom, and canned drafts stand in for
// Claude's. Approve and post sends nothing: the demo only marks the ticket.
// Disconnect deletes a sample account from the stand-in; Connect puts it back
// without Truto Link, since the demo has no real help desk to sign in to.
// Use `npm run dev` with your own Truto team for real accounts.
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCannedDrafter } from '../server/drafter.mjs'
import { startFakeTruto, VALID_TOKEN } from '../test/fake-truto.mjs'
import { TENANT_ID } from '../test/seed.mjs'
import { startDev } from './serve.mjs'

const fake = await startFakeTruto()
const dir = await mkdtemp(join(tmpdir(), 'ai-support-agent-demo-'))
await startDev({
  label: 'AI support agent demo, with sample data',
  port: Number(process.env.PORT) || 3000,
  apiPort: Number(process.env.API_PORT) || 3001,
  config: {
    token: VALID_TOKEN,
    apiUrl: fake.url,
    tenantId: TENANT_ID,
    dataFile: join(dir, 'support.json'),
    demo: true,
    // A short wait, so the page shows drafts arriving as Claude's would.
    drafter: createCannedDrafter({ delayMs: 400 }),
    restoreDemoAccount: (integration) => fake.restore(integration),
  },
})
