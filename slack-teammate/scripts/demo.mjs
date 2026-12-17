// `npm run demo`: the teammate with sample data, and no Truto account, no
// Slack and no AI key. A stand-in for the Truto API (the one the tests use)
// serves a product team's Slack, Jira and Google Drive, and the teammate
// answers with its canned brain. The Chat page stands in for Slack.
//
// Nothing is ever sent anywhere: a confirmed write goes to the stand-in only.
// Disconnect deletes a sample account from the stand-in; Connect puts it back
// without Truto Link, since the demo has no real apps to sign in to.
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startFakeTruto, VALID_TOKEN } from '../test/fake-truto.mjs'
import { BOT_USER_ID, TENANT_ID } from '../test/seed.mjs'
import { startDev } from './serve.mjs'

const POLL_SECONDS = 15
const fake = await startFakeTruto()
const dir = await mkdtemp(join(tmpdir(), 'slack-teammate-demo-'))
await startDev({
  label: 'Slack teammate demo, with sample data',
  port: Number(process.env.PORT) || 3000,
  apiPort: Number(process.env.API_PORT) || 3001,
  config: {
    token: VALID_TOKEN,
    apiUrl: fake.url,
    tenantId: TENANT_ID,
    dataFile: join(dir, 'teammate.json'),
    anthropicKey: null,
    model: null,
    tracker: null,
    jiraProjectKey: null,
    linearTeamKey: null,
    slack: { channels: ['launch', 'eng', 'design'], pollSeconds: POLL_SECONDS, threadDays: 7, mode: 'internal' },
    demo: true,
    restoreDemoAccount: (integration) => fake.restore(integration),
  },
}).catch((error) => {
  console.error(`✗ ${error.message}`)
  process.exit(1)
})

// A moment after it starts, Priya mentions the teammate in #launch, so the
// next poll has a mention to answer and the Activity page a reply to confirm.
setTimeout(() => {
  fake.slackSay({ channel: 'C01LAUNCH', user: 'U01PRIYA', text: `<@${BOT_USER_ID}> what's blocking the launch?` })
  console.log(`Priya asked the teammate in #launch. It answers within ${POLL_SECONDS} s; the reply waits on the Activity page for your Confirm.`)
}, 2000).unref()
