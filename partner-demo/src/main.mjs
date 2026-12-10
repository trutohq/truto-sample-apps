// Starts the demo app on http://127.0.0.1:3000 (this machine only).
import { serve } from '@hono/node-server'
import { loadConfig } from './config.mjs'
import { createApp } from './server.mjs'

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
serve({ fetch: createApp({ config }).fetch, hostname: '127.0.0.1', port: config.port }, ({ port }) => {
  console.log(`Northwind Dental demo on http://127.0.0.1:${port} (tenant "${config.tenantId}")`)
})
