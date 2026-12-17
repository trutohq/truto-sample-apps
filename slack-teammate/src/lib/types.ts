// What the teammate's server answers. The pages never see a token, a key or an account's sign-in.

export type SlackStatus = {
  mode: 'internal' | 'distributed'
  state: 'off' | 'listening' | 'limited' | 'stopped'
  sentence: string
  problem?: string | null
  callsPerDay: number
  channels: { name: string; problem: string | null }[]
}

export type AppStatus = {
  key: 'slack' | 'jira' | 'linear' | 'drive'
  integration: string
  label: string
  description: string
  account: { id: string; status: 'connected' | 'reconnect' } | null
}

export type AccountsResponse = {
  demo: boolean
  brain: 'claude' | 'canned'
  tracker: string | null
  slack: SlackStatus
  apps: AppStatus[]
}

export type Thread = { channel: string; channelName: string | null; ts: string; text: string; user: string; replyCount: number }
export type ThreadsResponse = { threads: Thread[]; slack: SlackStatus }

export type Action = {
  id: string
  kind: 'create_issue' | 'post_message'
  status: 'pending' | 'done' | 'cancelled'
  input: { title?: string; description?: string; text?: string }
  target: { app: string; label: string; channel?: string }
  where: string
  createdAt: string
  doneAt: string | null
  result: { key?: string; url?: string; ts?: string | null } | null
  error: { error: string; code: string } | null
}

export type Read = { app: string; what: string }

export type ChatResponse = { conversation_id: string; text: string; reads: Read[]; actions: Action[]; brain: 'claude' | 'canned' }

export type ActivityEntry = {
  id: string
  at: string
  where: string
  app: string
  what: string
  result: 'read' | 'waiting' | 'done' | 'failed' | 'cancelled'
  detail?: string
  actionId?: string
}

export type ActivityResponse = { pending: Action[]; activity: ActivityEntry[] }
