// Starts the stand-in for Truto and the app's server against it, for the tests.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../server/app.mjs'
import { createCannedDrafter } from '../server/drafter.mjs'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { TENANT_ID } from './seed.mjs'

// A fixed "now": Wednesday 16 December 2026, 09:00 UTC.
export const NOW = Date.parse('2026-12-16T09:00:00.000Z')

// `drafter: null` uses the app's own choice (Claude, or canned in the demo).
export async function startApp({ fake = {}, app = {}, token = VALID_TOKEN, drafter = createCannedDrafter(), autoDrafts = 50 } = {}) {
  const truto = await startFakeTruto({ now: () => NOW, ...fake })
  const dir = mkdtempSync(join(tmpdir(), 'ai-support-'))
  const logs = []
  const { config: extraConfig = {}, ...extra } = app
  const server = createApp({
    config: { token, apiUrl: truto.url, tenantId: TENANT_ID, dataFile: join(dir, 'support.json'), port: 3000, pagePorts: [5173], autoDrafts, ...extraConfig },
    now: () => NOW,
    sleep: async () => {},
    log: (line) => logs.push(line),
    ...(drafter ? { drafter } : {}),
    ...extra,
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
      await server.draftsIdle()
      await truto.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

export const callsTo = (truto, pattern) => truto.state.calls.filter((c) => pattern.test(c.path))

export const withApp = async (options, fn) => {
  const t = await startApp(options)
  try {
    await fn(t)
  } finally {
    await t.close()
  }
}
