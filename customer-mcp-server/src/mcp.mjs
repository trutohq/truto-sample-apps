// Gives an AI agent read-only access to one customer's connected app (their
// CRM, help desk, HR or accounting system) through a Truto MCP server.
//
//   npm start                      create a read-only MCP server that expires in 60 minutes,
//                                  try it, and print the setup for Claude Code and Cursor
//   npm start -- --delete <id>     delete that MCP server before it expires
//
// The MCP server URL is a secret: whoever has it can read the customer's data
// until it expires. This script prints it only inside the client setup, and
// never logs it anywhere else.
import { pathToFileURL } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createTrutoClient, nextStep } from './truto.mjs'

export const DEFAULT_EXPIRES_IN_MINUTES = 60
const SERVER_NAME = 'customer-mcp-server-example'

// Creates an MCP server limited to read tools (list and get), that stops
// working after `expiresInMinutes`. Returns its id, URL and expiry only: the
// raw token in Truto's answer is dropped so it cannot end up in a log.
export async function createMcpServer({ truto, accountId, expiresInMinutes = DEFAULT_EXPIRES_IN_MINUTES, now = Date.now() }) {
  const created = await truto.post(`/integrated-account/${encodeURIComponent(accountId)}/mcp`, {
    name: SERVER_NAME,
    config: { methods: ['read'] },
    expires_at: new Date(now + expiresInMinutes * 60_000).toISOString(),
  })
  return { id: created.id, url: created.url, expires_at: created.expires_at }
}

export async function deleteMcpServer({ truto, accountId, id }) {
  await truto.delete(`/integrated-account/${encodeURIComponent(accountId)}/mcp/${encodeURIComponent(id)}`)
}

// Connects the way an AI agent does, lists the tools, and calls the first
// list tool for a few records. The tools come from the connected app: a CRM
// gives contacts and deals, a help desk gives tickets.
export async function tryMcpServer(url, { sample = 3 } = {}) {
  const client = new Client({ name: 'customer-mcp-server-example', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url)))
  try {
    const { tools } = await client.listTools()
    const listTool = tools.find((t) => t.name.startsWith('list_all_'))
    let preview
    if (listTool) {
      const answer = await client.callTool({ name: listTool.name, arguments: { limit: sample } })
      preview = { tool: listTool.name, text: answer.content?.find((c) => c.type === 'text')?.text ?? '' }
    }
    return { tools: tools.map((t) => t.name), preview }
  } finally {
    await client.close()
  }
}

// The setup an AI client needs. This is the only place the URL appears.
export function clientSetup(url, key = 'customer-app') {
  return {
    claudeCode: `claude mcp add --transport http ${key} ${url}`,
    cursor: JSON.stringify({ mcpServers: { [key]: { url } } }, null, 2),
  }
}

export async function main(argv = process.argv.slice(2), env = process.env, log = console.log) {
  const accountId = env.TRUTO_INTEGRATED_ACCOUNT_ID
  if (!accountId) throw new Error('TRUTO_INTEGRATED_ACCOUNT_ID is missing: the id of the connected account, from the Truto dashboard.')
  const truto = createTrutoClient({ token: env.TRUTO_API_TOKEN, apiUrl: env.TRUTO_API_URL || undefined })

  if (argv[0] === '--delete') {
    if (!argv[1]) throw new Error('Give the MCP server id to delete: npm start -- --delete <id>')
    await deleteMcpServer({ truto, accountId, id: argv[1] })
    log(`Deleted MCP server ${argv[1]}. Its URL no longer works.`)
    return { deleted: argv[1] }
  }

  const minutes = env.MCP_EXPIRES_IN_MINUTES ? Number(env.MCP_EXPIRES_IN_MINUTES) : DEFAULT_EXPIRES_IN_MINUTES
  // Truto refuses an expiry 60 seconds or less ahead. Two minutes leaves room
  // for the clock and the try below.
  if (!Number.isFinite(minutes) || minutes < 2) {
    throw new Error('MCP_EXPIRES_IN_MINUTES must be a number of minutes, 2 or more.')
  }
  const server = await createMcpServer({ truto, accountId, expiresInMinutes: minutes })
  log(`Created read-only MCP server ${server.id}. It expires at ${server.expires_at}.`)

  const tried = await tryMcpServer(server.url)
  log(`\nAn MCP client connected and found ${tried.tools.length} tools: ${tried.tools.join(', ')}.`)
  if (tried.preview) log(`${tried.preview.tool} answered: ${tried.preview.text.slice(0, 300)}${tried.preview.text.length > 300 ? '…' : ''}`)

  const setup = clientSetup(server.url)
  log('\nGive these to your AI client. They hold the secret URL: do not commit or share them.')
  log(`\nClaude Code:\n${setup.claudeCode}`)
  log(`\nCursor (.cursor/mcp.json):\n${setup.cursor}`)
  log(`\nTo turn it off before it expires: npm start -- --delete ${server.id}`)
  return { id: server.id, tools: tried.tools }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(nextStep(error))
    process.exitCode = 1
  })
}
