// Scoring an applicant against a job's must-haves.
//
// Claude (or, in the demo and without a key, the sample scorer) says for
// each must-have one of four results, with a short reason. Everything after
// that is code, so the same results always give the same score and rank:
//
//   score  = (2 × met + 1 × partly) ÷ (2 × must-haves), × 10, rounded
//   advance = every must-have met or partly, and a score of 7 or more
//   reject  = more than half of the must-haves clearly not met
//   maybe   = everything else
//
// "No evidence" (the profile says nothing) adds nothing to the score and
// never counts as "not met", so missing information alone never gives Reject.
import Anthropic, {
  APIConnectionError,
  APIConnectionTimeoutError,
  AuthenticationError,
  BadRequestError,
  InternalServerError,
  OverloadedError,
  PaymentRequiredError,
  PermissionDeniedError,
  RateLimitError,
  ServiceUnavailableError,
} from '@anthropic-ai/sdk'
import { redactText } from './redact.mjs'

export const RESULTS = ['met', 'partly', 'not_met', 'no_evidence']
export const MODEL = 'claude-opus-5-5'
export const MAX_REASON_CHARS = 200
export const ADVANCE_AT = 7

// The score and the recommendation, from the results alone.
export function computeScore(results) {
  const count = (r) => results.filter((x) => x.result === r).length
  const total = results.length
  const met = count('met')
  const partly = count('partly')
  const notMet = count('not_met')
  const noEvidence = count('no_evidence')
  // The profile shows nothing for any must-have: no number at all ("Not
  // enough to score"), since 0/10 would read as a bad fit.
  const score = total && noEvidence < total ? Math.round((10 * (2 * met + partly)) / (2 * total)) : null
  let recommendation = 'maybe'
  if (total && notMet * 2 > total) recommendation = 'reject'
  else if (total && notMet === 0 && noEvidence === 0 && score >= ADVANCE_AT) recommendation = 'advance'
  return { score, met, partly, notMet, noEvidence, recommendation }
}

const ORDER = { advance: 0, maybe: 1, reject: 2 }

// Highest score first; then more met; then the one who applied first; then by id.
// After every scored applicant: those with nothing to score on, then the unscored.
export function rankApplicants(list) {
  const group = (s) => (!s ? 2 : s.score === null ? 1 : 0)
  return [...list].sort((a, b) => {
    const sa = a.score
    const sb = b.score
    if (group(sa) !== group(sb)) return group(sa) - group(sb)
    if (!sa) return String(a.id).localeCompare(String(b.id))
    if (sa.score === null) return String(a.appliedAt || '').localeCompare(String(b.appliedAt || '')) || String(a.id).localeCompare(String(b.id))
    return (
      sb.score - sa.score ||
      ORDER[sa.recommendation] - ORDER[sb.recommendation] ||
      sb.met - sa.met ||
      String(a.appliedAt || '').localeCompare(String(b.appliedAt || '')) ||
      String(a.id).localeCompare(String(b.id))
    )
  })
}

// A scoring answer that can't be used, in plain words.
export class AiError extends Error {
  constructor(message, code, details) {
    super(message)
    this.name = 'AiError'
    this.code = code
    this.details = details
  }
}

// Checks the results: one per must-have, each a known result, with a short
// reason that goes through the same redaction as the applicant's profile.
export function checkResults(raw, mustHaves) {
  const list = Array.isArray(raw?.results) ? raw.results : null
  if (!list) throw new AiError('Claude answered in a shape the app does not know. Try again.', 'ai_shape', 'no results list')
  return mustHaves.map((text, i) => {
    const found = list.find((r) => Number(r?.mustHave) === i + 1)
    if (!found || !RESULTS.includes(found.result)) {
      throw new AiError('Claude did not answer every must-have. Try again.', 'ai_shape', `must-have ${i + 1} missing or unknown`)
    }
    const reason = redactText(String(found.reason || '')).slice(0, MAX_REASON_CHARS)
    return { mustHave: text, result: found.result, reason: reason || 'No reason given.' }
  })
}

export const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          mustHave: { type: 'integer', description: 'The must-have number, from 1.' },
          result: { type: 'string', enum: RESULTS },
          reason: { type: 'string', description: 'One short sentence that points to the evidence in the profile.' },
        },
        required: ['mustHave', 'result', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['results'],
  additionalProperties: false,
}

export const INSTRUCTIONS = `You help a recruiter screen job applicants. You never decide: the recruiter does.

You get a job title, its numbered must-haves, and what the applicant's profile says (current position, company, tags and the recruiter's notes). For each must-have, answer one result:
- "met": the profile clearly shows it.
- "partly": the profile shows some of it, or something close.
- "not_met": the profile clearly shows the applicant does not have it.
- "no_evidence": the profile says nothing either way.

Rules:
- Judge only job-related skills and experience in the profile. Missing information is "no_evidence", never "not_met": an applicant is never marked down for what the profile does not say.
- Ignore names, photos, age, gender, race or ethnicity, religion, national origin or citizenship, disability, pregnancy or family status, sexual orientation, veteran status, and the years of a degree or of birth. Some of these were replaced by "[removed]"; never guess what was there, and never mention any of them in a reason.
- Each reason is one short sentence, at most 25 words, about the evidence (or its absence) for that must-have.
- Answer every must-have exactly once, by its number.`

function prompt(input) {
  const list = input.mustHaves.map((m, i) => `${i + 1}. ${m}`).join('\n')
  return `Job: ${input.job.title}\n\nMust-haves:\n${list}\n\nApplicant profile (JSON):\n${JSON.stringify(input.applicant)}`
}

// Claude, through Anthropic's SDK. `fetchImpl` lets the tests and the demo
// see (and refuse) every call.
export function createClaudeScorer({ apiKey, fetchImpl, baseURL, maxRetries = 2, timeoutMs = 60_000 }) {
  const client = new Anthropic({ apiKey, maxRetries, timeout: timeoutMs, ...(fetchImpl ? { fetch: fetchImpl } : {}), ...(baseURL ? { baseURL } : {}) })
  return {
    kind: 'claude',
    label: 'Claude',
    async score(input) {
      const message = await client.messages.create({
        model: MODEL,
        max_tokens: 2000,
        system: INSTRUCTIONS,
        output_config: { effort: 'low', format: { type: 'json_schema', schema: OUTPUT_SCHEMA } },
        messages: [{ role: 'user', content: prompt(input) }],
      })
      if (message.stop_reason === 'refusal') throw new AiError('Claude declined to score this applicant. Read the profile yourself.', 'ai_refused')
      if (message.stop_reason === 'max_tokens' || message.stop_reason === 'model_context_window_exceeded') {
        throw new AiError('Claude\'s answer was cut off. Try again; if it keeps happening, shorten the must-haves.', 'ai_cut_off', message.stop_reason)
      }
      const text = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('')
      let raw
      try {
        raw = JSON.parse(text)
      } catch {
        throw new AiError('Claude answered in a shape the app does not know. Try again.', 'ai_shape', 'not JSON')
      }
      return { results: checkResults(raw, input.mustHaves), by: 'Claude' }
    },
  }
}

// A failed scoring call, in plain words. Anthropic's own text stays in `details`.
export function plainAiError(error) {
  if (error instanceof AiError) return { error: error.message, code: error.code, details: error.details }
  const details = error?.message || String(error)
  if (error instanceof AuthenticationError) {
    return { error: 'Anthropic didn\'t accept the app\'s AI key. Check ANTHROPIC_API_KEY in the .env file, then restart the app.', code: 'ai_key', details }
  }
  if (error instanceof PermissionDeniedError) {
    return { error: 'The AI key isn\'t allowed to use this model. Check the key\'s workspace in the Claude Console.', code: 'ai_forbidden', details }
  }
  if (error instanceof PaymentRequiredError || (error instanceof BadRequestError && /credit|billing/i.test(details))) {
    return { error: 'The Anthropic account behind the AI key is out of credit. Check it in the Claude Console.', code: 'ai_credit', details }
  }
  if (error instanceof RateLimitError) return { error: 'Claude is getting too many calls right now. Wait a minute, then score again.', code: 'ai_busy', details }
  if (error instanceof APIConnectionTimeoutError) return { error: 'Claude took too long to answer. Try again in a minute.', code: 'ai_slow', details }
  if (error instanceof APIConnectionError) return { error: 'The app couldn\'t reach Claude. Check the internet connection, then try again.', code: 'ai_unreachable', details }
  if (error instanceof OverloadedError || error instanceof InternalServerError || error instanceof ServiceUnavailableError) {
    return { error: 'Claude isn\'t answering right now. Try again in a few minutes.', code: 'ai_down', details }
  }
  return { error: 'Claude couldn\'t score this applicant. Try again; if it keeps happening, the details say why.', code: 'ai_error', details }
}
