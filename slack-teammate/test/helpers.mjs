// Starts the stand-ins for Truto (and, when asked, Anthropic) and the
// teammate's server against them, for the tests.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../server/app.mjs'
import { createClaudeClient } from '../server/brain.mjs'
import { startFakeAnthropic, VALID_KEY } from './fake-anthropic.mjs'
import { startFakeTruto, VALID_TOKEN } from './fake-truto.mjs'
import { TENANT_ID } from './seed.mjs'

// A fixed "now": Wednesday 16 December 2026, 09:00 UTC.
export const NOW = Date.parse('2026-12-16T09:00:00.000Z')

export function testConfig(dir, extra = {}) {
  return {
    token: VALID_TOKEN,
    apiUrl: 'http://127.0.0.1:1',
    tenantId: TENANT_ID,
    dataFile: join(dir, 'teammate.json'),
    port: 3000,
    pagePorts: [5173],
    publicUrl: 'http://127.0.0.1:3000',
    anthropicKey: null,
    model: 'claude-opus-5-5',
    tracker: null,
    jiraProjectKey: null,
    linearTeamKey: null,
    ...extra,
    slack: { channels: ['launch', 'eng'], pollSeconds: 60, threadDays: 7, mode: 'internal', ...(extra.slack || {}) },
  }
}

// `clock` lets a test move time on: clock.now += 60_000.
export async function startApp({ fake = {}, config = {}, claude, token = VALID_TOKEN, app = {} } = {}) {
  const clock = { now: NOW }
  const now = () => clock.now
  const truto = await startFakeTruto({ now, ...fake })
  const anthropic = claude ? await startFakeAnthropic(claude) : null
  const dir = mkdtempSync(join(tmpdir(), 'slack-teammate-'))
  const logs = []
  const server = createApp({
    config: testConfig(dir, { apiUrl: truto.url, token, ...config }),
    now,
    sleep: async () => {},
    log: (line) => logs.push(line),
    ...(anthropic ? { claudeClient: createClaudeClient({ apiKey: claude.key || VALID_KEY, baseURL: anthropic.url }) } : {}),
    ...app,
  })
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
    anthropic,
    clock,
    logs,
    dir,
    call,
    close: async () => {
      await server.listener.close()
      await truto.close()
      await anthropic?.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

export const callsTo = (truto, pattern) => truto.state.calls.filter((c) => pattern.test(c.path))
