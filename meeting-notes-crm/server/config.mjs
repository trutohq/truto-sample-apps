// Reads the app's settings from the environment (`npm run dev` loads .env).
// Only the server reads these: the Truto token and the Anthropic key never
// reach the browser, and nothing here is logged.
export const DEFAULT_API_URL = 'https://api.truto.one'
export const DEFAULT_ANTHROPIC_URL = 'https://api.anthropic.com'
export const DEFAULT_TENANT_ID = 'sales-rep'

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
    // Optional. Without it, the app works but "Write summary" says to add it.
    // Read here, from .env only: the AI client never looks at the shell or a
    // login profile for a key (see server/ai.mjs).
    anthropicKey: (env.ANTHROPIC_API_KEY || '').trim() || null,
    anthropicUrl: DEFAULT_ANTHROPIC_URL,
    dataFile: env.DATA_FILE || '.data/meetings.json',
    port,
    // The addresses the pages are opened at, for the Origin check on writes.
    pagePorts: [port],
    demo: false,
  }
}
