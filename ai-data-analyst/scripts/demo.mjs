// `npm run demo`: the app with a made-up company's data and no accounts.
// A stand-in for the Truto API (the one the tests use) serves Loomwork's
// HubSpot, Stripe and Zendesk data. No Truto token and no Anthropic key: the
// six ready-made questions work, free questions are off.
//
// DEMO_APPS=hubspot,stripe connects only those apps, to see how the app
// copes with a missing one.
import { analystSeed, TENANT_ID } from '../test/seed.mjs'
import { startFakeTruto, VALID_TOKEN } from '../test/fake-truto.mjs'
import { startDev } from './serve.mjs'

const today = new Date().toISOString().slice(0, 10)
const only = (process.env.DEMO_APPS || '').split(',').map((s) => s.trim()).filter(Boolean)
const accounts = analystSeed({ today }).filter((a) => !only.length || only.includes(a.integration.name))
const fake = await startFakeTruto({ accounts, today })
await startDev({
  label: 'AI data analyst demo, with sample data',
  port: Number(process.env.PORT) || 3000,
  apiPort: Number(process.env.API_PORT) || 3001,
  config: { token: VALID_TOKEN, apiUrl: fake.url, tenantId: TENANT_ID, anthropicKey: null, model: null, demo: true },
})
