// `npm start`: the built pages and the API on one port, on this computer only.
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { createApp } from './app.mjs'
import { loadConfig } from './config.mjs'

let config
try {
  config = loadConfig()
} catch (error) {
  console.error(`✗ ${error.message}`)
  process.exit(1)
}

const app = createApp({ config, distDir: fileURLToPath(new URL('../dist', import.meta.url)) })
serve({ fetch: app.fetch, hostname: '127.0.0.1', port: config.port }, () => {
  console.log(`Slack teammate on http://127.0.0.1:${config.port}${config.anthropicKey ? '' : ' (no ANTHROPIC_API_KEY: it answers only the four examples)'}`)
  app.listener.start()
})
