// Runs the auto-reply against a local stand-in for api.truto.one with sample
// tickets. No account or token needed. Nothing leaves this computer.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startStandIn, SAMPLE_ACCOUNT_ID } from '../stand-in/truto.mjs'
import { main } from '../src/reply.mjs'
import { nextStep } from '../src/truto.mjs'

const standIn = await startStandIn()
const dir = await mkdtemp(join(tmpdir(), 'ticket-auto-reply-'))
const env = {
  TRUTO_API_URL: standIn.url,
  TRUTO_API_TOKEN: standIn.token,
  TRUTO_INTEGRATED_ACCOUNT_ID: SAMPLE_ACCOUNT_ID,
  REPLIED_FILE: join(dir, 'replied.json'),
}
try {
  console.log(`Stand-in Truto API on ${standIn.url}, with 2 open sample tickets and 1 closed one.\n`)
  console.log('1. Draft replies (sends nothing):')
  await main([], env)
  console.log('\n2. Post them, with --send:')
  await main(['--send'], env)
  console.log(`The stand-in help desk now holds ${standIn.state.accounts[0].data.comments.length} new comments.`)
  console.log('\n3. Run --send again: tickets already answered are skipped.')
  await main(['--send'], env)
  console.log('\n4. The same call on a plan without the unified APIs:')
  standIn.state.accounts[0].unified = false
  await main([], env).catch((error) => console.log(nextStep(error)))
  console.log('\nDone. To use your own help desk, copy .env.example to .env, fill it in, and run npm start.')
} finally {
  await standIn.close()
  await rm(dir, { recursive: true, force: true })
}
