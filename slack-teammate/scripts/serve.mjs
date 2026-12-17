// Runs the teammate's server and, in front of it, the Vite dev server for the
// pages, both on this computer only. Used by `npm run dev` and `npm run demo`.
import { serve } from '@hono/node-server'
import { createServer } from 'vite'
import { createApp } from '../server/app.mjs'

export async function startDev({ config, label, apiPort = 3001, port = config.port || 3000 }) {
  // Writes come from the Vite pages (port) or straight to the server (apiPort).
  const app = createApp({ config: { ...config, port: apiPort, pagePorts: [port], publicUrl: config.publicUrl || `http://127.0.0.1:${port}` } })
  let api
  await new Promise((resolve) => (api = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: apiPort }, resolve)))
  process.env.TEAMMATE_API_PORT = String(apiPort)
  const vite = await createServer({ server: { host: '127.0.0.1', port, strictPort: true } })
  await vite.listen()
  console.log(`${label} on http://127.0.0.1:${port}`)
  app.listener.start()
  return {
    app,
    vite,
    close: async () => {
      await app.listener.close()
      await vite.close()
      await new Promise((resolve) => api.close(resolve))
    },
  }
}
