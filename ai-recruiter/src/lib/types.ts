// What the app's own server answers. The browser never sees Truto's or
// Anthropic's answers as they are.

export type AppStatus = {
  key: string
  integration: string
  label: string
  description: string
  account: { id: string; status: 'connected' | 'reconnect' } | null
}

export type AccountsResponse = { demo: boolean; scorer: string; apps: AppStatus[] }

export type JobsResponse = { ats: string; jobs: { id: string; title: string }[] }

export type Recommendation = 'advance' | 'maybe' | 'reject'
export type Result = 'met' | 'partly' | 'not_met' | 'no_evidence'

export type ScoreSummary = {
  // null when the profile shows nothing for any must-have.
  score: number | null
  // true when a part of the applicant's name is also a word of the job: not scored.
  checkByHand?: boolean
  recommendation: Recommendation
  met: number
  partly: number
  notMet: number
  noEvidence: number
}

export type MustHaveResult = { mustHave: string; result: Result; reason: string }

export type FullScore = ScoreSummary & { results: MustHaveResult[]; by: string; at: string }

export type ApplicantRow = { id: string; name: string; stage: string | null; appliedAt: string | null; score: ScoreSummary | null }

export type JobResponse = {
  ats: string
  scorer: string
  job: { id: string; title: string }
  mustHaves: string[]
  applicants: ApplicantRow[]
  more: boolean
}

export type ScoreRun = { scored: number; failed: { id: string; name: string; error: string; code: string }[]; remaining: number }

export type Stage = { id: string; title: string; type: string | null }

export type Interviewer = { userId: string; email: string; name: string; role: string | null }

export type ApplicationResponse = {
  ats: string
  scorer: string
  application: { id: string; status: string | null; stage: (Stage & { planId: string | null }) | null; appliedAt: string | null }
  job: { id: string; title: string }
  candidate: {
    name: string
    emails: string[]
    phones: string[]
    position: string
    company: string
    location: string
    tags: string[]
  }
  notes: { id: string; text: string; at: string | null }[]
  stages: Stage[]
  nextStage: Stage | null
  interviewers: Interviewer[]
  mustHaves: string[]
  score: FullScore | null
}

export type Slot = { start: string; end: string }

export type SlotsResponse = { slots: Slot[]; unreadable: string[]; via: 'free_busy' | 'events'; timeZone: string }
