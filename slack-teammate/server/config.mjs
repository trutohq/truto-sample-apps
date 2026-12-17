// Reads the teammate's settings from the environment (`node --env-file=.env`).
// The Truto token and the Anthropic key stay on the server: they are never
// sent to the pages and never written to a log.
export const DEFAULT_API_URL = 'https://api.truto.one'
export const DEFAULT_TENANT_ID = 'product-team'
export const DEFAULT_MODEL = 'claude-opus-5-5'

const list = (value) =>
  String(value || '')
    .split(',')
    .map((s) => s.trim().replace(/^#/, '').toLowerCase())
    .filter(Boolean)

const number = (value, fallback, { min, max }) => {
  const n = Number(value)
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback
}

export function loadConfig(env = process.env) {
  const token = (env.TRUTO_API_TOKEN || '').trim()
  if (!token) {
    throw new Error(
      'TRUTO_API_TOKEN is not set. Copy .env.example to .env and paste your Truto API token into it (Truto dashboard → Settings → API tokens).'
    )
  }
  const port = Number(env.PORT) || 3000
  const mode = (env.SLACK_APP_MODE || 'internal').trim().toLowerCase()
  if (mode !== 'internal' && mode !== 'distributed') throw new Error('SLACK_APP_MODE must be internal or distributed.')
  const tracker = (env.TRACKER || '').trim().toLowerCase()
  if (tracker && tracker !== 'jira' && tracker !== 'linear') throw new Error('TRACKER must be jira or linear.')
  return {
    token,
    apiUrl: (env.TRUTO_API_URL || DEFAULT_API_URL).replace(/\/+$/, ''),
    tenantId: (env.TRUTO_TENANT_ID || DEFAULT_TENANT_ID).trim(),
    dataFile: env.DATA_FILE || '.data/teammate.json',
    port,
    // The addresses the pages are opened at, for the Origin check on writes.
    pagePorts: [port],
    // Where the person who runs the teammate opens its pages: the link in Slack replies.
    publicUrl: (env.PUBLIC_URL || `http://127.0.0.1:${port}`).replace(/\/+$/, ''),
    // Without a key the teammate answers only the four examples, with canned answers.
    anthropicKey: (env.ANTHROPIC_API_KEY || '').trim() || null,
    model: (env.ANTHROPIC_MODEL || DEFAULT_MODEL).trim(),
    slack: {
      // Only these channels are read. There is no "all channels" setting: each
      // channel costs Truto calls on every poll (README, "What it costs").
      channels: list(env.SLACK_CHANNELS),
      pollSeconds: number(env.SLACK_POLL_SECONDS, 60, { min: 15, max: 3600 }),
      // A mention in a thread whose first message is older than this is not seen.
      threadDays: number(env.SLACK_THREAD_DAYS, 7, { min: 1, max: 30 }),
      // internal: your own workspace's app. distributed: an app other
      // workspaces install, which Slack limits to 1 history read a minute.
      mode,
    },
    // Where "file a bug" files: Jira first when both are connected, unless TRACKER=linear.
    tracker: tracker || null,
    jiraProjectKey: (env.JIRA_PROJECT_KEY || '').trim().toUpperCase() || null,
    linearTeamKey: (env.LINEAR_TEAM_KEY || '').trim().toUpperCase() || null,
  }
}
