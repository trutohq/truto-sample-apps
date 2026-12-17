// Plain words for a failed call to Claude (the Anthropic API). Anthropic's
// own text goes in `details`, behind "Show details" on the page; it never
// holds the API key.
import Anthropic from '@anthropic-ai/sdk'

// Thrown when a question runs past its time (QUESTION_TIMEOUT_MS) or Claude
// does not finish within its turns.
export class AnalystError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AnalystError'
    this.code = code
  }
}

export const NO_KEY_MESSAGE = 'Free questions need an Anthropic API key. Add ANTHROPIC_API_KEY to the .env file, then restart the app.'

const PLAIN = {
  no_key: NO_KEY_MESSAGE,
  anthropic_key: 'Anthropic didn\'t accept the API key. Check ANTHROPIC_API_KEY in the .env file, then restart the app.',
  anthropic_permission: 'This Anthropic API key may not use the model the app asks for. Check ANTHROPIC_MODEL in the .env file, or the key\'s workspace.',
  anthropic_model: 'Anthropic doesn\'t know the model the app asks for. Check ANTHROPIC_MODEL in the .env file.',
  anthropic_credit: 'The Anthropic account has no credit left. Add credit in the Anthropic Console, then ask again.',
  anthropic_busy: 'Claude is getting too many questions from this key right now. Wait a minute, then ask again.',
  anthropic_down: 'Claude isn\'t answering right now. That\'s on Anthropic\'s side. Try again in a few minutes.',
  anthropic_refused: 'Anthropic refused the question. Try asking it another way.',
  anthropic_unreachable: 'The app couldn\'t reach Anthropic. Check this computer\'s internet connection, then ask again.',
  timeout: 'Claude took too long to answer. Ask again, or ask a simpler question.',
  too_many_steps: 'Claude couldn\'t finish this answer. Ask a simpler or more specific question.',
  declined: 'Claude declined to answer this question.',
  unexpected: 'Something went wrong while Claude worked on this question. Ask again.',
}

export function plainAnthropicError(error) {
  const say = (code, details = error?.message) => ({ error: PLAIN[code], code, ...(details ? { details: String(details).slice(0, 500) } : {}) })
  if (error instanceof AnalystError) return say(error.code, null)
  if (error instanceof Anthropic.APIUserAbortError || error instanceof Anthropic.APIConnectionTimeoutError) return say('timeout', null)
  if (error instanceof Anthropic.APIConnectionError) return say('anthropic_unreachable')
  if (error instanceof Anthropic.APIError) {
    const type = error.error?.error?.type || error.error?.type
    const status = error.status
    if (status === 401) return say('anthropic_key')
    if (status === 403) return say('anthropic_permission')
    if (status === 404) return say('anthropic_model')
    if (status === 402 || type === 'billing_error') return say('anthropic_credit')
    if (status === 429) return say('anthropic_busy')
    if (status === 408 || status === 504) return say('timeout')
    if (status >= 500) return say('anthropic_down')
    return say('anthropic_refused')
  }
  return say('unexpected')
}
