// Runs the sync against a local stand-in for api.truto.one with sample data,
// so you can see it work before you connect a real CRM. No account or token
// needed. Nothing leaves this computer.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startStandIn, SAMPLE_ACCOUNT_ID } from '../stand-in/truto.mjs'
import { main } from '../src/sync.mjs'
import { nextStep } from '../src/truto.mjs'

const standIn = await startStandIn()
const dir = await mkdtemp(join(tmpdir(), 'crm-contacts-sync-'))
const env = {
  TRUTO_API_URL: standIn.url,
  TRUTO_API_TOKEN: standIn.token,
  TRUTO_INTEGRATED_ACCOUNT_ID: SAMPLE_ACCOUNT_ID,
  CONTACTS_FILE: join(dir, 'contacts.json'),
}
try {
  console.log(`Stand-in Truto API on ${standIn.url}, with 3 sample contacts.\n`)
  console.log('1. First sync:')
  await main([], env)
  console.log('\n2. Create a contact, then sync again:')
  await main(['--create', 'Dee Example', 'dee@example.com'], env)
  console.log('\n3. The same call on a plan without the unified APIs:')
  standIn.state.accounts[0].unified = false
  await main([], env).catch((error) => console.log(nextStep(error)))
  console.log('\nDone. To use your own CRM, copy .env.example to .env, fill it in, and run npm start.')
} finally {
  await standIn.close()
  await rm(dir, { recursive: true, force: true })
}
