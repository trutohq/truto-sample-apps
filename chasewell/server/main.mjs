// Starts Chasewell on http://127.0.0.1:3000 (this machine only).
// `npm start` serves the built pages from dist/; `npm run dev` runs Vite in front of it.
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { loadConfig } from './config.mjs'
import { createApp } from './app.mjs'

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
const distDir = fileURLToPath(new URL('../dist', import.meta.url))
const app = createApp({ config, distDir })
serve({ fetch: app.fetch, hostname: '127.0.0.1', port: config.port }, ({ port }) => {
  console.log(`Chasewell for ${config.businessName} on http://127.0.0.1:${port} (tenant "${config.tenantId}")`)
})
