// What the app's server answers (server/app.mjs).

export type AppStatus = {
  key: 'calendar' | 'hubspot' | 'salesforce'
  integration: string
  label: string
  description: string
  account: { id: string; status: 'connected' | 'reconnect' } | null
}

// crmInUse: the CRM the app reads and writes, when one is connected.
export type AccountsResponse = { demo: boolean; aiReady: boolean; crmInUse: 'hubspot' | 'salesforce' | null; apps: AppStatus[] }

// An app the server could not read, in one plain sentence.
export type Problem = { app: string; label: string; code: string; error: string; details?: string }

export type Meta = {
  problems: Problem[]
  connected: { calendar: boolean; crm: string | null }
  capped: boolean
}

export type MeetingRow = {
  id: string
  title: string
  start: string
  people: string[]
  deal: { id: string; name: string } | null
  status: string
}

export type MeetingsResponse = Meta & { meetings: MeetingRow[] }

export type Attendee = { email: string; name: string | null; self: boolean }

export type DealView = {
  id: string
  name: string
  stage: string | null
  stageLabel: string | null
  amount: number | string | null
  closeDate: string | null
  nextStep: string | null
  accountName: string | null
}

export type ContactValue = { email: string; firstName: string | null; lastName: string | null }

export type Change = {
  id: string
  field: 'stage' | 'amount' | 'closeDate' | 'nextStep' | 'contact'
  label: string
  before: string | number | null
  after: string | number | ContactValue
  beforeText?: string | null
  afterText?: string
  why: string
  applied: boolean
}

export type Proposal = {
  id: string
  createdAt: string
  summary: string
  nextSteps: string[]
  risks: string[]
  hasDeal: boolean
  changes: Change[]
  dropped: { label: string; reason: string }[]
}

export type MeetingView = Meta & {
  aiReady: boolean
  meeting: { id: string; title: string; start: string; end: string | null; attendees: Attendee[] }
  crm: { label: string; contactsOnDeal: boolean } | null
  deal: DealView | null
  matchedBy: 'contact' | 'domain' | 'picked' | null
  noDeal: string | null
  otherDeals: { id: string; name: string }[]
  deals: { id: string; name: string }[]
  transcript: { text: string; source: 'paste' | 'upload' | 'demo'; name: string | null; savedAt: string } | null
  proposal: Proposal | null
}

export type ApplyResult = { id: string; ok: boolean; already?: boolean; error?: string }
export type ApplyResponse = { results: ApplyResult[]; view: MeetingView }

export type DemoTranscript = { id: string; title: string; meetingTitle: string; text: string }
