// The seed, read through the fake Truto by the app's own readers: the tables
// the app works on in the demo.
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { analystSeed, HUBSPOT_ACCOUNT_ID, STRIPE_ACCOUNT_ID, ZENDESK_ACCOUNT_ID } from './seed.mjs'
import { createTrutoClient } from '../server/truto.mjs'
import { readHubSpot } from '../server/sources/hubspot.mjs'
import { readStripe } from '../server/sources/stripe.mjs'
import { readZendesk } from '../server/sources/zendesk.mjs'

export async function seedTables(today = '2026-12-17') {
  const fake = await startFakeTruto({ accounts: analystSeed({ today }), today })
  try {
    const truto = createTrutoClient({ token: VALID_TOKEN, apiUrl: fake.url, log: () => {}, sleep: async () => {} })
    const parts = await Promise.all([
      readHubSpot(truto, HUBSPOT_ACCOUNT_ID, { today }),
      readStripe(truto, STRIPE_ACCOUNT_ID, { today }),
      readZendesk(truto, ZENDESK_ACCOUNT_ID, { today }),
    ])
    return Object.assign({}, ...parts.map((p) => p.tables))
  } finally {
    await fake.close()
  }
}
