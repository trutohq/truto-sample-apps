// Claude reads a call transcript and writes the summary, next steps, risks
// and proposed CRM changes, as JSON checked against a zod schema.
//
// The key comes from the app's config only. The client is built with an
// explicit apiKey, authToken: null and baseURL, so the SDK never falls back
// to ANTHROPIC_AUTH_TOKEN, ANTHROPIC_BASE_URL or a login profile on the
// computer. Without a key in config, no client is built at all.
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'

export const MODEL = 'claude-opus-5-5'
export const MAX_TRANSCRIPT_CHARS = 200_000
export const MAX_TOKENS = 8000
export const AI_TIMEOUT_MS = 180_000
// When Opus 5.5 is overloaded, the API answers with its fallback model
// instead of a 529 (platform.claude.com: server-side fallback).
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01'

const why = z.string().describe('The exact words from the transcript that support this change, copied character for character.')
export const SummarySchema = z.object({
  summary: z.string().describe('What the call was about and what was agreed, in 3 to 6 sentences.'),
  next_steps: z.array(z.string()).describe('Who does what next, one item each.'),
  risks: z.array(z.string()).describe('What could stop or delay the deal. Empty when none was said.'),
  changes: z.object({
    stage: z.object({ value: z.string().describe('A stage id from the list given.'), why }).nullable(),
    amount: z.object({ value: z.number().describe('The deal amount, a plain number.'), why }).nullable(),
    close_date: z.object({ value: z.string().describe('YYYY-MM-DD'), why }).nullable(),
    next_step: z.object({ value: z.string().describe('The one next step, at most 255 characters.'), why }).nullable(),
  }),
  contacts: z
    .array(z.object({ email: z.string(), first_name: z.string(), last_name: z.string(), why }))
    .describe('People from the call who should be added to the CRM. Only people whose email was said or is in the attendee list.'),
})

// One failed summary, with the one sentence the page shows.
export class AiError extends Error {
  constructor(code, message, details = null) {
    super(message)
    this.name = 'AiError'
    this.code = code
    this.details = details
  }
}

export const AI_ERRORS = {
  no_key: 'Add ANTHROPIC_API_KEY to .env to write summaries.',
  bad_key: 'The Anthropic API key was refused. Check ANTHROPIC_API_KEY in .env.',
  busy: 'Claude is busy. Try again in a minute.',
  refused: 'Claude declined to summarize this transcript.',
  cut_short: 'The summary was cut short. Try a shorter transcript.',
  timeout: "Claude didn't answer in time. Try again.",
  unreachable: 'Could not reach Claude. Check the internet connection, then try again.',
  unreadable: "Claude's answer could not be read. Try again.",
  failed: 'Claude could not write the summary. Try again; if it keeps happening, the details say why.',
}
const fail = (code, details) => new AiError(code, AI_ERRORS[code], details)

export function checkTranscript(text) {
  const transcript = typeof text === 'string' ? text : ''
  if (!transcript.trim()) throw new AiError('transcript_empty', 'The transcript is empty.')
  if (transcript.length > MAX_TRANSCRIPT_CHARS) {
    throw new AiError(
      'transcript_too_long',
      `This transcript is too long: ${transcript.length.toLocaleString('en-US')} characters. The limit is ${MAX_TRANSCRIPT_CHARS.toLocaleString('en-US')}.`
    )
  }
  return transcript
}

// The SDK's errors in the page's words. Only the status and the API's own
// error type go in the details, never a header.
export function aiErrorOf(error) {
  if (error instanceof AiError) return error
  const details = error?.status ? `Anthropic answered ${error.status}: ${error?.error?.error?.type || error?.message || ''}`.trim() : error?.message || String(error)
  if (error instanceof Anthropic.APIConnectionTimeoutError) return fail('timeout', details)
  if (error instanceof Anthropic.APIConnectionError) return fail('unreachable', details)
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return fail('bad_key', details)
  if (error instanceof Anthropic.RateLimitError || (error instanceof Anthropic.APIError && error.status >= 500)) return fail('busy', details)
  return fail('failed', details)
}

const SYSTEM = `You read the transcript of a sales call and update the CRM for the sales rep.
Write in plain, short sentences. Only use what was said in the call: never guess.
Propose a CRM change only when the transcript clearly supports it, and copy the exact supporting words into "why".
Leave a change null when the call did not settle it, or when it equals the current value.
The stage must be one of the stage ids given. A date is YYYY-MM-DD. An amount is a plain number in the deal's currency.
When no deal is given, set every change to null and leave contacts empty.`

function describe({ meeting, deal, stages, crmLabel, today, knownEmails }) {
  const lines = [`Today is ${today}.`, `Meeting: ${meeting.title}, ${meeting.start}.`, `Attendees: ${meeting.attendees.map((a) => a.email).join(', ') || 'none listed'}.`]
  if (deal) {
    lines.push(
      `Deal in ${crmLabel}: ${deal.name}.`,
      `Now: stage ${deal.stage ?? 'none'}, amount ${deal.amount ?? 'none'}, close date ${deal.closeDate ?? 'none'}, next step ${deal.nextStep ?? 'none'}.`,
      `Stage ids: ${stages.map((s) => `${s.id} (${s.label})`).join(', ')}.`,
      `Already in ${crmLabel}: ${knownEmails.join(', ') || 'nobody'}.`
    )
  } else {
    lines.push('No deal is given.')
  }
  return lines.join('\n')
}

// A summarizer bound to the app's config. `summarize` answers the parsed
// summary or throws an AiError.
export function createAi(config) {
  let client = null
  function getClient() {
    if (!config.anthropicKey) throw fail('no_key')
    client ??= new Anthropic({
      apiKey: config.anthropicKey,
      authToken: null,
      baseURL: config.anthropicUrl,
      timeout: config.anthropicTimeoutMs ?? AI_TIMEOUT_MS,
      maxRetries: config.anthropicRetries ?? 2,
      logLevel: 'off',
    })
    return client
  }

  async function summarize({ transcript, meeting, deal = null, stages = [], crmLabel = 'the CRM', today, knownEmails = [] }) {
    const text = checkTranscript(transcript)
    const anthropic = getClient()
    // The SDK's own parse throws on JSON it cannot read, before the stop
    // reason can be checked: this one answers null instead, and the zod
    // check below decides.
    const format = betaZodOutputFormat(SummarySchema)
    const lenient = {
      ...format,
      parse: (content) => {
        try {
          return format.parse(content)
        } catch {
          return null
        }
      },
    }
    let message
    try {
      message = await anthropic.beta.messages.parse(
        {
          model: MODEL,
          max_tokens: MAX_TOKENS,
          betas: [FALLBACK_BETA],
          fallbacks: 'default',
          output_config: { effort: 'medium', format: lenient },
          system: SYSTEM,
          messages: [
            {
              role: 'user',
              content: `${describe({ meeting, deal, stages, crmLabel, today, knownEmails })}\n\n<transcript>\n${text}\n</transcript>`,
            },
          ],
        },
        { timeout: config.anthropicTimeoutMs ?? AI_TIMEOUT_MS }
      )
    } catch (error) {
      throw aiErrorOf(error)
    }
    if (message.stop_reason === 'refusal') throw fail('refused', message.stop_details?.explanation || null)
    if (message.stop_reason === 'max_tokens') throw fail('cut_short', `stop_reason max_tokens after ${message.usage?.output_tokens ?? '?'} tokens`)
    const checked = SummarySchema.safeParse(message.parsed_output)
    if (!checked.success) throw fail('unreadable', checked.error.message)
    return checked.data
  }

  return { summarize, hasKey: () => Boolean(config.anthropicKey) }
}
