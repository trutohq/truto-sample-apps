// Runs the teammate's server and, in front of it, the Vite dev server for the
// pages, both on this computer only. Used by `npm run dev` and `npm run demo`.
import { serve } from '@hono/node-server'
import { createServer } from 'vite'
import { createApp } from '../server/app.mjs'

export async function startDev({ config, label, apiPort = 3001, port = config.port || 3000 }) {
  // Writes come from the Vite pages (port) or straight to the server (apiPort).
  const app = createApp({ config: { ...config, port: apiPort, pagePorts: [port], publicUrl: config.publicUrl || `http://127.0.0.1:${port}` } })
  let api
  await new Promise((resolve, reject) => {
    api = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: apiPort }, resolve)
    api.once('error', (error) => reject(error.code === 'EADDRINUSE' ? new Error(`Port ${apiPort} is in use. Stop what runs there, or set API_PORT to a free port.`) : error))
  })
  process.env.TEAMMATE_API_PORT = String(apiPort)
  let vite
  try {
    vite = await createServer({ server: { host: '127.0.0.1', port, strictPort: true } })
    await vite.listen()
  } catch (error) {
    await new Promise((resolve) => api.close(resolve))
    throw /in use/i.test(String(error?.message)) ? new Error(`Port ${port} is in use. Stop what runs there, or set PORT to a free port.`) : error
  }
  console.log(`${label} on http://127.0.0.1:${port}`)
  app.listener.start()
  const close = async () => {
    await app.listener.close()
    await vite.close()
    await new Promise((resolve) => api.close(resolve))
  }
  // Ctrl-C, or a stop from a process manager, closes everything and exits.
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => close().finally(() => process.exit(0)))
  return { app, vite, close }
}
