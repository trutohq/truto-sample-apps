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
await startDev({ config, label: 'AI-native CRM', apiPort: Number(process.env.API_PORT) || 3001 })
