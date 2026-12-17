// `npm start`: the app on http://127.0.0.1:3000 (this computer only), serving
// the built pages from dist/ (`npm run build` first).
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
if (!config.anthropicKey) console.warn('ANTHROPIC_API_KEY is not set: the ready-made questions work, free questions are off.')
const distDir = fileURLToPath(new URL('../dist', import.meta.url))
const app = createApp({ config, distDir })
serve({ fetch: app.fetch, hostname: '127.0.0.1', port: config.port }, ({ port }) => {
  console.log(`AI data analyst on http://127.0.0.1:${port} (tenant "${config.tenantId}")`)
})
