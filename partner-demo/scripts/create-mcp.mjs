// Step 4: give each account a read-only MCP server for an AI agent.
// Safe to run again: it first deletes the demo's earlier servers on each
// account, so they never pile up against the plan's per-account limit.
import { pathToFileURL } from 'node:url'
import {
  DEMO_SERVER_NAME,
  accountLabel,
  readServers,
  run,
  setup,
  tenantAccounts,
  writeServers,
} from '../src/demo.mjs'
import { redact } from '../src/truto.mjs'

export const EXPIRES_IN_DAYS = 30

export function serverKey(account) {
  const name = account?.integration?.name || 'account'
  return `${name}-${account.id.slice(0, 8)}`.replace(/[^a-zA-Z0-9_-]/g, '-')
}

export function clientConfigSnippets(servers) {
  const entries = Object.values(servers)
  const claudeCode = entries
    .map((s) => `claude mcp add --transport http ${s.key} ${s.url}`)
    .join('\n')
  const cursor = JSON.stringify(
    { mcpServers: Object.fromEntries(entries.map((s) => [s.key, { url: s.url }])) },
    null,
    2
  )
  const claudeDesktop = JSON.stringify(
    {
      mcpServers: Object.fromEntries(
        entries.map((s) => [s.key, { command: 'npx', args: ['-y', 'mcp-remote', s.url] }])
      ),
    },
    null,
    2
  )
  return { claudeCode, cursor, claudeDesktop }
}

// Deletes the demo's earlier servers on one account: those named
// DEMO_SERVER_NAME and the one the local file remembers.
async function deleteEarlierServers(truto, accountId, rememberedId) {
  const existing = await truto.listAll(`/integrated-account/${accountId}/mcp`)
  const ids = new Set(existing.filter((s) => s.name === DEMO_SERVER_NAME).map((s) => s.id))
  if (rememberedId && existing.some((s) => s.id === rememberedId)) ids.add(rememberedId)
  for (const id of ids) await truto.delete(`/integrated-account/${accountId}/mcp/${id}`)
  return ids.size
}

export async function main(deps = {}) {
  const { config, truto } = setup(deps)
  const log = deps.log || console.log
  const now = deps.now || (() => Date.now())
  const accounts = await tenantAccounts(truto, config.tenantId)
  if (accounts.length === 0) {
    throw new Error(`No accounts yet for tenant "${config.tenantId}". Run \`npm run connect\` first.`)
  }
  const servers = await readServers(config.serversFile)
  for (const account of accounts) {
    const replaced = await deleteEarlierServers(truto, account.id, servers[account.id]?.id)
    const expiresAt = new Date(now() + EXPIRES_IN_DAYS * 24 * 60 * 60 * 1000).toISOString()
    const created = await truto.post(`/integrated-account/${account.id}/mcp`, {
      name: DEMO_SERVER_NAME,
      config: { methods: ['read'] },
      expires_at: expiresAt,
    })
    servers[account.id] = {
      id: created.id,
      key: serverKey(account),
      integration: accountLabel(account),
      url: created.url,
      expires_at: created.expires_at || expiresAt,
    }
    // Saved after each account, so a failure later never loses this server's id.
    await writeServers(config.serversFile, servers)
    log(
      `${accountLabel(account)}: read-only MCP server ${redact(created.url)}` +
        (replaced ? ` (replaced ${replaced} earlier one${replaced > 1 ? 's' : ''})` : '')
    )
  }
  const snippets = clientConfigSnippets(
    Object.fromEntries(accounts.map((a) => [a.id, servers[a.id]]))
  )
  log(`\nSaved the full URLs to ${config.serversFile} (only you can read it; keep it secret).`)
  log(`They stop working in ${EXPIRES_IN_DAYS} days. Run \`npm run cleanup\` to remove them sooner.`)
  if (deps.printSnippets !== false) {
    log('\nClaude Code:\n' + snippets.claudeCode)
    log('\nCursor (.cursor/mcp.json):\n' + snippets.cursor)
    log('\nClaude Desktop (claude_desktop_config.json):\n' + snippets.claudeDesktop)
  }
  return servers
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) run(() => main())
