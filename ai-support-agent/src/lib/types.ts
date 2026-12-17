// The shapes the app's server answers with (server/app.mjs).

export type AppKey = 'zendesk' | 'intercom'

export interface Problem {
  app: AppKey
  label: string
  code: string
  error: string
  details?: string | null
}

export interface ArticlesProblem {
  code: string
  error: string
  details?: string | null
}

export interface Meta {
  refreshedAt: string
  problems: Problem[]
  capped: string[]
  connected: Record<AppKey, boolean>
  articles: Record<AppKey, { count: number; problem: ArticlesProblem | null } | null>
  drafting: number
}

export interface Customer {
  name: string | null
  email: string | null
}

// What the inbox shows for a ticket: what the app did with it so far.
export type RowState = 'not_drafted' | 'drafting' | 'ready' | 'needs_human' | 'error' | 'posted' | 'unconfirmed' | 'handed'

export interface TicketRow {
  key: string
  app: AppKey
  appLabel: string
  id: string
  subject: string
  customer: Customer | null
  preview: string
  status: string
  updatedAt: string | null
  state: RowState
  confidence: Confidence | null
  reasons: string[]
}

export interface InboxResponse extends Meta {
  tickets: TicketRow[]
}

export type Confidence = 'high' | 'medium' | 'low'

export interface Message {
  id: string
  author: { name: string; role: 'customer' | 'agent' | 'bot' }
  internal: boolean
  at: string | null
  text: string
}

export interface Source {
  id: string
  title: string
  url: string | null
}

export interface Draft {
  state: 'not_drafted' | 'drafting' | 'ready' | 'none' | 'error'
  reply: string | null
  sources: Source[]
  confidence: Confidence | null
  tone: 'calm' | 'frustrated' | 'angry' | null
  reason: string | null
  needsHuman: boolean
  reasons: string[]
  code: string | null
  error: string | null
  details: string | null
}

export interface Post {
  state: 'posted' | 'unconfirmed'
  isPublic: boolean
  at: string
  // The text that was posted; null for a post saved before the app kept it.
  text: string | null
}

export interface Handed {
  lastCustomerId: string | null
  at: string
}

export interface TicketResponse extends TicketRow {
  messages: Message[]
  draft: Draft
  post: Post | null
  handed: Handed | null
  articlesProblem: ArticlesProblem | null
  demo: boolean
}

export interface AccountStatus {
  id: string
  status: 'connected' | 'reconnect'
}

export interface AppStatus {
  key: AppKey
  integration: string
  label: string
  description: string
  account: AccountStatus | null
}

export interface AccountsResponse {
  demo: boolean
  apps: AppStatus[]
}
