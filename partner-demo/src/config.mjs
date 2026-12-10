// Reads the demo's settings from the environment (load them with `node --env-file=.env`).
export const DEFAULT_API_URL = 'https://api.truto.one'
export const DEFAULT_TENANT_ID = 'northwind-dental'

export function loadConfig(env = process.env) {
  const token = (env.TRUTO_API_TOKEN || '').trim()
  if (!token) {
    throw new Error(
      'TRUTO_API_TOKEN is not set. Copy .env.example to .env and paste your Truto API token into it (Truto dashboard → Settings → API tokens).'
    )
  }
  return {
    token,
    apiUrl: (env.TRUTO_API_URL || DEFAULT_API_URL).replace(/\/+$/, ''),
    tenantId: (env.TENANT_ID || DEFAULT_TENANT_ID).trim(),
    serversFile: env.MCP_SERVERS_FILE || '.mcp-servers.json',
  }
}
