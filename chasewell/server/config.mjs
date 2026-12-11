// Reads the app's settings from the environment (`node --env-file=.env`).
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
    tenantId: (env.DEMO_TENANT_ID || DEFAULT_TENANT_ID).trim(),
    businessName: (env.BUSINESS_NAME || 'Northwind Dental').trim(),
    webhookSecret: (env.TRUTO_WEBHOOK_SECRET || '').trim(),
    dataFile: env.DATA_FILE || '.data/accounts.json',
    port: Number(env.PORT) || 3000,
  }
}
