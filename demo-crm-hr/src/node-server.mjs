// Runs the same Worker code on plain Node, on 127.0.0.1 only.
// `npm start` reads DEMO_API_KEY from .env; `npm run demo` sets a local key.

import { createServer } from 'node:http'
import { handle } from './worker.mjs'

export function startServer({ port = 8787, env = process.env } = {}) {
  const server = createServer(async (req, res) => {
    try {
      const url = `http://${req.headers.host ?? '127.0.0.1'}${req.url}`
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const body = chunks.length && !['GET', 'HEAD'].includes(req.method) ? Buffer.concat(chunks) : undefined
      const request = new Request(url, { method: req.method, headers: req.headers, body })
      const response = await handle(request, env)
      res.writeHead(response.status, Object.fromEntries(response.headers))
      res.end(Buffer.from(await response.arrayBuffer()))
    } catch (error) {
      console.error('Request failed', error)
      res.writeHead(500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { code: 'internal_error', message: 'Something went wrong.' } }))
    }
  })
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!process.env.DEMO_API_KEY) {
    console.error('Set DEMO_API_KEY (copy .env.example to .env), or run `npm run demo`.')
    process.exit(1)
  }
  const server = await startServer({ port: Number(process.env.PORT ?? 8787) })
  const { port } = server.address()
  console.log(`Demo CRM and HR API on http://127.0.0.1:${port} (OpenAPI at /openapi.json)`)
}
