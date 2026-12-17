// `npm start`: the app on http://127.0.0.1:3000 (this computer only), serving
// the built pages from dist/. `npm run dev` runs Vite in front of it instead.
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
const distDir = fileURLToPath(new URL('../dist', import.meta.url))
const app = createApp({ config, distDir })
serve({ fetch: app.fetch, hostname: '127.0.0.1', port: config.port }, ({ port }) => {
  console.log(`Meeting notes to CRM on http://127.0.0.1:${port} (tenant "${config.tenantId}")`)
  if (!config.anthropicKey) console.log('No ANTHROPIC_API_KEY in .env: the app runs, but cannot write summaries.')
})
