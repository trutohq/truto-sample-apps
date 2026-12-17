// The shapes the app's server answers with (server/app.mjs, server/crm.mjs).

export type AppKey = 'hubspot' | 'gmail' | 'calendar'

export interface Problem {
  app: AppKey
  label: string
  code: string
  error: string
  details?: string
}

export interface Meta {
  refreshedAt: string
  problems: Problem[]
  capped: string[]
  connected: Record<AppKey, boolean>
  emailWindowStart: string | null
  emailWindowLabel: string | null
}

export interface ColdCheck {
  ok: boolean
  reason: string | null
}

export interface EmailRef {
  id: string
  subject: string
  at: string
  direction: 'sent' | 'received'
}

export interface MeetingRef {
  id: string
  title: string
  start: string
}

export interface Person {
  key: string
  contactId: string | null
  name: string
  email: string | null
  company: string | null
  inHubSpot: boolean
  emails: EmailRef[]
  meetings: MeetingRef[]
  lastEmail: string | null
  nextMeeting: MeetingRef | null
  lastTouch: string | null
  why?: string
}

export interface Deal {
  id: string
  name: string
  company: string | null
  contacts: string[]
  stage: string | null
  stageLabel: string
  pipeline: string
  stages: { id: string; label: string }[] | null
  amount: number | null
  open: boolean | null
  lastTouch: string | null
  daysQuiet: number | null
  nextMeeting: MeetingRef | null
  goingCold: boolean
}

export interface Meeting {
  id: string
  title: string
  start: string
  with: { name: string; email: string }[]
}

export interface TodayResponse extends Meta {
  meetings: Meeting[]
  goingCold: Deal[]
  suggested: Person[]
  coldCheck: ColdCheck
}

export interface PeopleResponse extends Meta {
  people: Person[]
}

export interface DealsResponse extends Meta {
  deals: Deal[]
  coldCheck: ColdCheck
  pipelinesRead: boolean
}

export interface AppStatus {
  key: AppKey
  integration: string
  label: string
  description: string
  account: { id: string; status: 'connected' | 'reconnect' } | null
}

export interface AccountsResponse {
  demo: boolean
  apps: AppStatus[]
}
