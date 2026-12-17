// `npm run demo`: the app with sample data, no Truto account and no
// Anthropic key. Two local stand-ins (the ones the tests use) answer for
// Truto (Google Calendar, HubSpot, Salesforce) and for Claude (canned
// summaries of the five demo transcripts). It never reads .env and never
// calls a real app. Disconnect deletes a sample account from the stand-in;
// Connect puts it back without Truto Link, since the demo has no real apps.
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startFakeAnthropic, DEMO_KEY } from '../test/fake-anthropic.mjs'
import { startFakeTruto, VALID_TOKEN } from '../test/fake-truto.mjs'
import { TENANT_ID } from '../test/seed.mjs'
import { startDev } from './serve.mjs'

export async function startDemo({ port = Number(process.env.PORT) || 3000, apiPort = Number(process.env.API_PORT) || 3001, crm = process.env.DEMO_CRM || 'hubspot' } = {}) {
  const fake = await startFakeTruto({ crm })
  const claude = await startFakeAnthropic()
  const dir = await mkdtemp(join(tmpdir(), 'meeting-notes-crm-demo-'))
  const dev = await startDev({
    label: 'Meeting notes to CRM demo, with sample data',
    port,
    apiPort,
    config: {
      token: VALID_TOKEN,
      apiUrl: fake.url,
      tenantId: TENANT_ID,
      anthropicKey: DEMO_KEY,
      anthropicUrl: claude.url,
      dataFile: join(dir, 'meetings.json'),
      demo: true,
      restoreDemoAccount: (integration) => fake.restore(integration),
    },
  })
  return {
    fake,
    claude,
    close: async () => {
      await dev.close()
      await fake.close()
      await claude.close()
    },
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await startDemo()
