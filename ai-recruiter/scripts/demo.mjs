// `npm run demo`: the app with sample data, no Truto account and no AI key.
// A stand-in for the Truto API (the one the tests use) serves a recruiting
// team's Ashby and Google Calendar, all made up. Scores come from the sample
// scorer, even when ANTHROPIC_API_KEY is set. Every fetch in this process is
// refused unless it goes to 127.0.0.1, so the demo never sends anything out.
// Disconnect deletes a sample account from the stand-in; Connect puts it back.
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startFakeTruto, VALID_TOKEN } from '../test/fake-truto.mjs'
import { createStore } from '../server/store.mjs'
import { NOW, SAMPLE_MUST_HAVES, TENANT_ID } from '../test/seed.mjs'
import { guardGlobalFetch } from './localOnly.mjs'
import { startDev } from './serve.mjs'

guardGlobalFetch()
const fake = await startFakeTruto()
const dir = await mkdtemp(join(tmpdir(), 'ai-recruiter-demo-'))
const dataFile = join(dir, 'recruiter.json')
// Each sample job starts with its must-haves written, so Score applicants works at once.
const store = createStore(dataFile)
for (const [jobId, list] of Object.entries(SAMPLE_MUST_HAVES)) await store.saveMustHaves('acct-ashby', jobId, list)
// The sample calendars are for one week: the demo's clock starts on its Monday morning.
const started = Date.now()
const demoNow = () => NOW + (Date.now() - started)
await startDev({
  label: 'AI recruiter demo, with sample data',
  port: Number(process.env.PORT) || 3000,
  apiPort: Number(process.env.API_PORT) || 3001,
  config: {
    token: VALID_TOKEN,
    anthropicKey: null,
    apiUrl: fake.url,
    tenantId: TENANT_ID,
    dataFile,
    demo: true,
    restoreDemoAccount: (integration) => fake.restore(integration),
  },
  appOptions: { now: demoNow },
})
