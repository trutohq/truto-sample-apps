// Reads the app's settings from the environment (`node --env-file=.env`).
export const DEFAULT_API_URL = 'https://api.truto.one'
export const DEFAULT_TENANT_ID = 'acme-analyst-demo'
export const DEFAULT_MODEL = 'claude-opus-5-5'
export const DEFAULT_ANTHROPIC_URL = 'https://api.anthropic.com'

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
    // Without a key the ready-made questions still work; free questions are off.
    anthropicKey: (env.ANTHROPIC_API_KEY || '').trim() || null,
    anthropicUrl: (env.ANTHROPIC_BASE_URL || DEFAULT_ANTHROPIC_URL).replace(/\/+$/, ''),
    model: (env.ANTHROPIC_MODEL || DEFAULT_MODEL).trim(),
    port: Number(env.PORT) || 3000,
  }
}
