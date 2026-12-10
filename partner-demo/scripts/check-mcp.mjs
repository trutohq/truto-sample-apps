// Step 5: see the tools an agent will get from each MCP server.
import { pathToFileURL } from 'node:url'
import { readServers, run } from '../src/demo.mjs'
import { loadConfig } from '../src/config.mjs'
import { mcpRequest, redact } from '../src/truto.mjs'

export async function main(deps = {}) {
  const config = loadConfig(deps.env || process.env)
  const log = deps.log || console.log
  const servers = await readServers(config.serversFile)
  const entries = Object.values(servers)
  if (entries.length === 0) {
    throw new Error(`No MCP servers saved in ${config.serversFile}. Run \`npm run mcp\` first.`)
  }
  const tools = {}
  for (const server of entries) {
    const result = await mcpRequest(server.url, 'tools/list', undefined, deps.fetchImpl || fetch)
    tools[server.key] = (result?.tools || []).map((t) => t.name)
    log(`\n${server.integration} (${redact(server.url)}): ${tools[server.key].length} tool(s)`)
    for (const name of tools[server.key]) log(`  ${name}`)
  }
  return tools
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) run(() => main())
