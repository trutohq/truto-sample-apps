// Starts the stand-in for Truto and the app's server against it, for the tests.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../server/app.mjs'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { TENANT_ID } from './seed.mjs'

// A fixed "now": Wednesday 16 December 2026, 09:00 UTC.
export const NOW = Date.parse('2026-12-16T09:00:00.000Z')

export async function startApp({ fake = {}, app = {}, token = VALID_TOKEN } = {}) {
  const truto = await startFakeTruto({ now: () => NOW, ...fake })
  const dir = mkdtempSync(join(tmpdir(), 'ai-crm-'))
  const logs = []
  const server = createApp({
    config: { token, apiUrl: truto.url, tenantId: TENANT_ID, dataFile: join(dir, 'crm.json'), port: 3000, pagePorts: [5173], ...(app.config || {}) },
    now: () => NOW,
    sleep: async () => {},
    log: (line) => logs.push(line),
    ...app,
  })
  // `app.request` sends no Host header: the app answers only on this computer.
  const call = async (method, path, body, headers = {}) => {
    const response = await server.request(path, {
      method,
      headers: { host: '127.0.0.1:3000', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    })
    const text = await response.text()
    let json = null
    try {
      json = text ? JSON.parse(text) : null
    } catch {
      json = null
    }
    return { status: response.status, json, text, headers: response.headers }
  }
  return {
    app: server,
    truto,
    logs,
    dir,
    call,
    close: async () => {
      await truto.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

export const callsTo = (truto, pattern) => truto.state.calls.filter((c) => pattern.test(c.path))
