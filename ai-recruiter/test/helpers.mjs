// Starts the stand-in for Truto and the app's server against it, for the tests.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../server/app.mjs'
import { createStore } from '../server/store.mjs'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { NOW, SAMPLE_MUST_HAVES, TENANT_ID } from './seed.mjs'

export { NOW }

// `mustHaves: true` writes the sample must-haves for each job before the app starts.
export async function startApp({ fake = {}, app = {}, token = VALID_TOKEN, mustHaves = true } = {}) {
  const truto = await startFakeTruto({ now: () => NOW, ...fake })
  const dir = mkdtempSync(join(tmpdir(), 'ai-recruiter-'))
  const dataFile = join(dir, 'recruiter.json')
  if (mustHaves) {
    const store = createStore(dataFile)
    for (const [jobId, list] of Object.entries(SAMPLE_MUST_HAVES)) await store.saveMustHaves('acct-ashby', jobId, list)
  }
  const logs = []
  const server = createApp({
    now: () => NOW,
    sleep: async () => {},
    log: (line) => logs.push(line),
    ...app,
    config: { token, anthropicKey: null, apiUrl: truto.url, tenantId: TENANT_ID, dataFile, port: 3000, pagePorts: [5173], ...(app.config || {}) },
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
export const writesTo = (truto) => truto.state.calls.filter((c) => c.method !== 'GET' && c.path.startsWith('/proxy/'))
