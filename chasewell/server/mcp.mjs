// One read-only MCP server per connected account, for an AI agent.
import { redact } from './truto.mjs'

// Every MCP server the app makes carries this name, so it can find and
// replace its own servers and leave others alone.
export const MCP_SERVER_NAME = 'chasewell'
export const MCP_EXPIRES_IN_DAYS = 7

// Truto's answer when an account has as many MCP servers as it allows: a 400
// "Maximum of N tokens allowed per integrated account. To raise the limit,
// email support@truto.one." (truto src/integrated-account/integratedAccountRouter.ts).
export function isServerLimit(error) {
  return (
    error?.status === 400 &&
    !error.remote &&
    /Maximum of \d+ tokens allowed/.test(String(error.body?.message || ''))
  )
}

async function ownServers(truto, accountId) {
  const servers = await truto.listAll(`/integrated-account/${accountId}/mcp`)
  return servers.filter((s) => s.name === MCP_SERVER_NAME)
}

async function deleteServers(truto, accountId, servers) {
  for (const server of servers) await truto.delete(`/integrated-account/${accountId}/mcp/${server.id}`)
  return servers.length
}

// Deletes this app's servers on an account.
export async function deleteOwnServers(truto, accountId) {
  return deleteServers(truto, accountId, await ownServers(truto, accountId))
}

// Replaces this app's servers on each account with a new read-only one.
// The new servers are made first, so a failure never leaves the agent with
// no working address: the old ones go only once every new one exists. When an
// account is at its limit, its old ones go first and the create is tried once
// more. On any other failure, only the servers this call made are deleted.
// The URLs go back to the browser once and are never stored.
export async function createServers(truto, accounts, { now = Date.now(), log = console.log } = {}) {
  const expiresAt = new Date(now + MCP_EXPIRES_IN_DAYS * 86_400_000).toISOString()
  const create = (account) =>
    truto.post(`/integrated-account/${account.id}/mcp`, {
      name: MCP_SERVER_NAME,
      config: { methods: ['read'] },
      expires_at: expiresAt,
    })
  const made = []
  try {
    for (const account of accounts) {
      let previous = await ownServers(truto, account.id)
      let created
      try {
        created = await create(account)
      } catch (error) {
        if (!isServerLimit(error) || previous.length === 0) throw error
        await deleteServers(truto, account.id, previous)
        previous = []
        created = await create(account)
      }
      made.push({ account, created, previous })
      log(`Created MCP server ${redact(created.url)} for account ${account.id}`)
    }
  } catch (error) {
    for (const { account, created } of made) {
      await truto.delete(`/integrated-account/${account.id}/mcp/${created.id}`).catch((cleanup) => {
        log(`Could not delete the new MCP server ${created.id} on account ${account.id}: ${cleanup.message}`)
      })
    }
    throw error
  }
  // The new servers work already, so an old one that will not go is logged,
  // not shown as a failure: the next create clears it if it fills the limit.
  for (const { account, previous } of made) {
    await deleteServers(truto, account.id, previous).catch((cleanup) => {
      log(`Could not delete an old MCP server on account ${account.id}: ${cleanup.message}`)
    })
  }
  const servers = made.map(({ account, created }) => {
    const integration = account.integration?.name || 'app'
    return { key: `chasewell-${integration}`, integration, url: created.url }
  })
  return { servers, expiresAt, snippets: clientSnippets(servers) }
}

export function clientSnippets(servers) {
  return {
    claudeCode: servers.map((s) => `claude mcp add --transport http ${s.key} ${s.url}`).join('\n'),
    cursor: JSON.stringify({ mcpServers: Object.fromEntries(servers.map((s) => [s.key, { url: s.url }])) }, null, 2),
  }
}
