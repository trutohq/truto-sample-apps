// Runs the example against a local stand-in for api.truto.one with a sample
// CRM account. No account or token needed. Nothing leaves this computer, and
// the URLs it prints point at the stand-in, which stops when the demo ends.
import { startStandIn, SAMPLE_ACCOUNT_ID } from '../stand-in/truto.mjs'
import { main } from '../src/mcp.mjs'

const standIn = await startStandIn()
const env = { TRUTO_API_URL: standIn.url, TRUTO_API_TOKEN: standIn.token, TRUTO_INTEGRATED_ACCOUNT_ID: SAMPLE_ACCOUNT_ID }
try {
  console.log(`Stand-in Truto API on ${standIn.url}, with one connected sample CRM.\n`)
  const { id } = await main([], env)
  console.log('\nDelete it again:')
  await main(['--delete', id], env)
  console.log('\nDone. To use a real connected account, copy .env.example to .env, fill it in, and run npm start.')
} finally {
  await standIn.close()
}
