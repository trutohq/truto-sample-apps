// Ashby, through Truto's Proxy API. Each call names the Proxy resource from
// Truto's Ashby catalog (truto.one/integrations/detail/ashby) and the fields
// from Ashby's API reference (developers.ashbyhq.com/reference).
//
// Ashby's key needs these module permissions (Truto's Ashby guide):
// jobsRead (jobs), candidatesRead (applications, candidates, notes),
// interviewsRead (interview stages), candidatesWrite (stage change, notes).
// A missing one answers 403 missing_endpoint_permission.

// The most applicants read for one job, 100 to a page.
export const MAX_APPLICANTS = 2000
// The most notes read for one candidate, for scoring.
const MAX_NOTES = 50

// Ashby answers some errors with `{ success: false, errors: [...] }` and a
// 200 (application.changeStage's ErrorResponse). Truto may pass that on as
// it is: turn it into an error the app handles like any other.
export class AshbyRefusal extends Error {
  constructor(path, errors) {
    const list = Array.isArray(errors) ? errors : []
    const messages = list.map((e) => (typeof e === 'string' ? e : e?.message || e?.code || '')).filter(Boolean)
    super(`Ashby refused ${path}: ${messages.join('; ') || 'no message'}`)
    this.name = 'AshbyRefusal'
    this.messages = messages
    this.codes = list.map((e) => (typeof e === 'object' && e ? e.code : null)).filter(Boolean)
  }
}

function checked(path, body) {
  if (body && typeof body === 'object' && body.success === false) throw new AshbyRefusal(path, body.errors)
  // Some answers keep Ashby's envelope: { success: true, results }.
  if (body && typeof body === 'object' && body.success === true && 'results' in body) return body.results
  return body
}

const unique = (values) => [...new Set(values.filter(Boolean))]
const fullName = (p) => [p?.firstName, p?.lastName].filter(Boolean).join(' ') || p?.name || p?.email || 'Unknown'

function toStage(s) {
  if (!s) return null
  return {
    id: s.id,
    title: s.title || 'Unnamed stage',
    type: s.type || null,
    order: Number.isFinite(s.orderInInterviewPlan) ? s.orderInInterviewPlan : null,
    planId: s.interviewPlanId || null,
  }
}

function toJob(j) {
  return {
    id: j.id,
    title: j.title || 'Untitled job',
    status: j.status || null,
    defaultPlanId: j.defaultInterviewPlanId || null,
    // job.hiringTeam: { userId, email, firstName, lastName, role } (Ashby: OverlayHiringTeamRole).
    team: (Array.isArray(j.hiringTeam) ? j.hiringTeam : [])
      .filter((m) => m && m.email)
      .map((m) => ({ userId: m.userId || m.email, email: String(m.email).toLowerCase(), name: fullName(m), role: m.role || null })),
  }
}

function toApplication(a) {
  return {
    id: a.id,
    candidateId: a.candidate?.id || null,
    name: a.candidate?.name || 'Unnamed applicant',
    email: a.candidate?.primaryEmailAddress?.value || null,
    status: a.status || null,
    stage: toStage(a.currentInterviewStage),
    appliedAt: a.createdAt || null,
    jobId: a.job?.id || a.jobId || null,
  }
}

export function createAshby(truto, accountId) {
  const q = (extra = {}) => ({ integrated_account_id: accountId, ...extra })
  const get = async (path, query) => checked(path, await truto.get(path, q(query)))
  const list = async (path, query, options) => {
    const { items, more } = await truto.listPages(path, q(query), options)
    return { items: items.map((x) => checked(path, x)), more }
  }

  return {
    label: 'Ashby',
    // Open jobs only (job.list status filter).
    async listJobs() {
      const { items } = await list('/proxy/jobs', { status: 'Open' })
      return items.map(toJob)
    },
    async getJob(jobId) {
      return toJob(await get(`/proxy/jobs/${encodeURIComponent(jobId)}`))
    },
    // interviewStage.list needs interviewPlanId and answers the stages in order.
    async listStages(planId) {
      const { items } = await list('/proxy/interview_stages', { interviewPlanId: planId })
      return items.map(toStage).map((s, i) => ({ ...s, order: s.order ?? i, planId: s.planId || planId })).sort((a, b) => a.order - b.order)
    },
    // Active applications of one job (application.list jobId and status filters).
    async listApplications(jobId, { max = MAX_APPLICANTS } = {}) {
      const { items, more } = await list('/proxy/applications', { jobId, status: 'Active' }, { max })
      // A filter Truto does not pass on would list every job's applications: keep this job's only.
      return { applications: items.map(toApplication).filter((a) => !a.jobId || a.jobId === jobId), more }
    },
    async getApplication(applicationId) {
      return toApplication(await get(`/proxy/applications/${encodeURIComponent(applicationId)}`))
    },
    // What scoring may read about a candidate, before redaction: see redact.mjs.
    async getCandidate(candidateId) {
      const c = await get(`/proxy/candidates/${encodeURIComponent(candidateId)}`)
      return {
        id: c.id,
        name: c.name || '',
        emails: unique([c.primaryEmailAddress?.value, ...(c.emailAddresses || []).map((e) => e?.value)]),
        phones: unique([c.primaryPhoneNumber?.value, ...(c.phoneNumbers || []).map((p) => p?.value)]),
        position: c.position || '',
        company: c.company || '',
        school: c.school || '',
        tags: (c.tags || []).map((t) => (typeof t === 'string' ? t : t?.title)).filter(Boolean),
        location: c.location?.locationSummary || '',
      }
    },
    async listNotes(candidateId) {
      const { items } = await list('/proxy/candidate_notes', { candidateId }, { max: MAX_NOTES })
      return items.map((n) => ({ id: n.id, text: String(n.content || '').replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').trim(), at: n.createdAt || null }))
    },
    // application.changeStage: applicationId and interviewStageId only. The app
    // never sends archiveReasonId or archiveEmail, so Ashby sends no email.
    async changeStage(applicationId, interviewStageId, idempotencyKey) {
      const path = '/proxy/applications/change_stage'
      return checked(path, await truto.request('POST', path, { query: q(), body: { applicationId, interviewStageId }, idempotencyKey }))
    },
    // candidate.createNote: plain text, and no notifications.
    async addNote(candidateId, text, idempotencyKey) {
      const path = '/proxy/candidate_notes'
      const body = { candidateId, note: { type: 'text/plain', value: text }, sendNotifications: false }
      return checked(path, await truto.request('POST', path, { query: q(), body, idempotencyKey }))
    },
  }
}

// The stage "Advance" moves to: the next one in the application's own plan.
// Never an Archived-type stage (that is a rejection, which only a person
// does in Ashby), and nothing after the last stage.
export function nextStage(stages, current) {
  if (!current) return null
  const i = stages.findIndex((s) => s.id === current.id)
  if (i < 0) return null
  const next = stages.slice(i + 1).find((s) => s.type !== 'Archived')
  return next || null
}
