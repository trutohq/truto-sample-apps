// Runs Chasewell's API server and, in front of it, the Vite dev server for
// the pages, both on this machine only. Used by `npm run dev` and `npm run demo`.
import { serve } from '@hono/node-server'
import { createServer } from 'vite'
import { createApp } from '../server/app.mjs'

export async function startDev({ config, label, apiPort = 3001, port = config.port || 3000 }) {
  const app = createApp({ config })
  let api
  await new Promise((resolve) => (api = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: apiPort }, resolve)))
  process.env.CHASEWELL_API_PORT = String(apiPort)
  const vite = await createServer({ server: { host: '127.0.0.1', port, strictPort: true } })
  await vite.listen()
  console.log(`${label} on http://127.0.0.1:${port} (tenant "${config.tenantId}")`)
  // The page server refuses requests for other host names, a tunnel's
  // included, so Truto's webhooks must reach the app server directly.
  console.log(`Webhooks: tunnel port ${apiPort}, for example: cloudflared tunnel --url http://127.0.0.1:${apiPort}`)
  // `close` stops both servers (the tests use it).
  return {
    vite,
    close: async () => {
      await vite.close()
      await new Promise((resolve) => api.close(resolve))
    },
  }
}
