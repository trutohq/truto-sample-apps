// `npm run dev`: the app against your Truto team, with the settings in .env.
import { loadConfig } from '../server/config.mjs'
import { startDev } from './serve.mjs'

try {
  process.loadEnvFile('.env')
} catch {
  // No .env: loadConfig says what is missing.
}
let config
try {
  config = loadConfig()
} catch (error) {
  console.error(`✗ ${error.message}`)
  process.exit(1)
}
if (!config.anthropicKey) console.log('No ANTHROPIC_API_KEY in .env: the app runs, but cannot write summaries.')
await startDev({ config, label: 'Meeting notes to CRM', apiPort: Number(process.env.API_PORT) || 3001 })
