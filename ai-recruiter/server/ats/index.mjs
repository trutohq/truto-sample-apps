// The applicant tracking systems the app can read, behind one shape. Ashby
// is built; another ATS is one more module with the same calls:
//
//   listJobs() → [{ id, title, status, defaultPlanId, team: [{ userId, email, name, role }] }]
//   getJob(id), listStages(planId) → [{ id, title, type, order, planId }]
//   listApplications(jobId, { max }) → { applications: [{ id, candidateId, name, email, stage, appliedAt }], more }
//   getApplication(id), getCandidate(id) → { name, emails, phones, position, company, school, tags, location }
//   listNotes(candidateId) → [{ id, text, at }]
//   changeStage(applicationId, stageId, key), addNote(candidateId, text, key)
//
// Greenhouse (Truto's "greenhouse": Harvest API) and Lever (Truto's "lever",
// with your own OAuth app) would be added here, then to ATS_PROVIDERS.
import { createAshby } from './ashby.mjs'

export const ATS_PROVIDERS = [{ key: 'ats', integration: 'ashby', label: 'Ashby', description: 'Jobs, applicants and stages', create: createAshby }]

export function atsFor(integration) {
  return ATS_PROVIDERS.find((p) => p.integration === integration) || null
}
