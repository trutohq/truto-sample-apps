// `npm run dev`: Chasewell against your Truto team, with the settings in .env.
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
if (!config.webhookSecret) {
  console.warn('TRUTO_WEBHOOK_SECRET is not set: the app will refuse every webhook until you add it to .env.')
}
await startDev({ config, label: `Chasewell for ${config.businessName}` })
