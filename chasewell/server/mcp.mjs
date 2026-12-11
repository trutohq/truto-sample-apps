// One read-only MCP server per connected account, for an AI agent.
import { redact } from './truto.mjs'

// Every MCP server the app makes carries this name, so it can find and
// replace its own servers and leave others alone.
export const MCP_SERVER_NAME = 'chasewell'
export const MCP_EXPIRES_IN_DAYS = 7

// Deletes this app's earlier servers on an account, so they never pile up
// against the plan's limit per account.
export async function deleteOwnServers(truto, accountId) {
  const servers = await truto.listAll(`/integrated-account/${accountId}/mcp`)
  const own = servers.filter((s) => s.name === MCP_SERVER_NAME)
  for (const server of own) await truto.delete(`/integrated-account/${accountId}/mcp/${server.id}`)
  return own.length
}

// Replaces this app's servers on each account with a new read-only one.
// The URLs go back to the browser once and are never stored.
export async function createServers(truto, accounts, { now = Date.now(), log = console.log } = {}) {
  const expiresAt = new Date(now + MCP_EXPIRES_IN_DAYS * 86_400_000).toISOString()
  const servers = []
  for (const account of accounts) {
    await deleteOwnServers(truto, account.id)
    const created = await truto.post(`/integrated-account/${account.id}/mcp`, {
      name: MCP_SERVER_NAME,
      config: { methods: ['read'] },
      expires_at: expiresAt,
    })
    const integration = account.integration?.name || 'app'
    servers.push({ key: `chasewell-${integration}`, integration, url: created.url })
    log(`Created MCP server ${redact(created.url)} for account ${account.id}`)
  }
  return { servers, expiresAt, snippets: clientSnippets(servers) }
}

export function clientSnippets(servers) {
  return {
    claudeCode: servers.map((s) => `claude mcp add --transport http ${s.key} ${s.url}`).join('\n'),
    cursor: JSON.stringify({ mcpServers: Object.fromEntries(servers.map((s) => [s.key, { url: s.url }])) }, null, 2),
  }
}
