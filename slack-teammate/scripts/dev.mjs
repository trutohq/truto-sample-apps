// `npm run dev`: the teammate with your own Truto team, from .env.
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

await startDev({
  config,
  label: `Slack teammate${config.anthropicKey ? '' : ' (no ANTHROPIC_API_KEY: it answers only the four examples)'}`,
  port: config.port,
  apiPort: Number(process.env.API_PORT) || 3001,
}).catch((error) => {
  console.error(`✗ ${error.message}`)
  process.exit(1)
})
