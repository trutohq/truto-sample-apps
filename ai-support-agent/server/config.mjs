// Reads the app's settings from the environment (`node --env-file=.env`).
export const DEFAULT_API_URL = 'https://api.truto.one'
export const DEFAULT_TENANT_ID = 'support-team'
export const DEFAULT_MODEL = 'claude-opus-5-5'

export function loadConfig(env = process.env) {
  const token = (env.TRUTO_API_TOKEN || '').trim()
  if (!token) {
    throw new Error(
      'TRUTO_API_TOKEN is not set. Copy .env.example to .env and paste your Truto API token into it (Truto dashboard → Settings → API tokens).'
    )
  }
  const port = Number(env.PORT) || 3000
  return {
    token,
    apiUrl: (env.TRUTO_API_URL || DEFAULT_API_URL).replace(/\/+$/, ''),
    tenantId: (env.TRUTO_TENANT_ID || DEFAULT_TENANT_ID).trim(),
    // Without a key the app still reads tickets; each draft says the key is missing.
    anthropicKey: (env.ANTHROPIC_API_KEY || '').trim() || null,
    model: (env.ANTHROPIC_MODEL || DEFAULT_MODEL).trim(),
    dataFile: env.DATA_FILE || '.data/support.json',
    port,
    // The addresses the pages are opened at, for the Origin check on writes.
    pagePorts: [port],
  }
}
