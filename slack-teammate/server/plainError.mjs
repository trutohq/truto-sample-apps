// Plain words for a failed call: whose side the problem is on, and what to do.
// The raw text goes in `details`, which the page keeps behind "Show details".
// plainError is copied from ai-native-crm/server/plainError.mjs; aiError is new.
import { TrutoApiError } from './truto.mjs'

// `appName` is the app the call went to ("Jira"), or null for Truto's own calls.
export function plainError(error, appName = null) {
  if (!(error instanceof TrutoApiError)) {
    return { error: 'Something went wrong. Try again.', code: 'unexpected', details: error?.message || String(error) }
  }
  const details = error.message
  const app = appName || 'The connected app'
  const status = error.status
  const body = error.body && typeof error.body === 'object' ? error.body : {}
  // The account's sign-in ended: Truto pauses it until it is connected again.
  if (error.code === 'integrated_account_needs_reauth' || (status === 401 && error.remote)) {
    return { error: `${app} signed the teammate out. Reconnect it on the Connections page, then try again.`, code: 'app_signed_out', details }
  }
  if (status === 401) {
    return {
      error: 'Truto didn\'t accept the teammate\'s API token. Check TRUTO_API_TOKEN in the .env file, then restart the teammate.',
      code: 'truto_token',
      details,
    }
  }
  // An app connected without all the access the teammate needs.
  // Google: truto_error_insight.forbidden_error.value.refusal_basis is scopes_missing
  // (truto.one/docs/guides/integrations/google). Slack: missing_scope.
  const refusal = body.truto_error_insight?.forbidden_error?.value?.refusal_basis
  if ((status === 403 && refusal === 'scopes_missing') || body.error === 'missing_scope') {
    return {
      error: `${app} did not give the teammate all the access it needs. Reconnect ${appName || 'it'} on the Connections page and allow everything it asks for.`,
      code: 'missing_scope',
      details,
    }
  }
  if (status === 402 || (status === 429 && error.code)) {
    return {
      error: 'Your Truto plan\'s limit is reached. Check your plan and usage in the Truto dashboard, then try again.',
      code: 'plan_limit',
      details,
    }
  }
  if (status === 429) {
    return error.remote
      ? { error: `${app} is getting too many calls right now. Wait a minute, then try again.`, code: 'app_busy', details }
      : { error: 'Truto is getting too many calls right now. Wait a minute, then try again.', code: 'truto_busy', details }
  }
  if (error.timedOut) {
    return { error: `${app} took too long to answer. Try again in a minute.`, code: 'slow', details }
  }
  if (error.remote && status >= 500) {
    return { error: `${app} isn't answering right now. That's on ${appName || 'the connected app'}'s side. Try again in a few minutes.`, code: 'app_down', details }
  }
  if (error.network || status >= 500) {
    return { error: 'Truto isn\'t answering right now. Try again in a minute.', code: 'truto_down', details }
  }
  const who = error.remote ? app : 'Truto'
  return { error: `${who} refused this request. Try again; if it keeps happening, the details say why.`, code: 'truto_error', details }
}

// A failed call to Claude (the Anthropic API), in one sentence. The SDK's
// errors carry `status`; a connection error has none. The key is never in the message.
export function aiError(error) {
  const details = error?.message || String(error)
  const status = error?.status
  const type = error?.error?.error?.type || error?.error?.type
  if (status === 401 || status === 403) {
    return { error: 'Claude didn\'t accept the teammate\'s key. Check ANTHROPIC_API_KEY in the .env file, then restart the teammate.', code: 'ai_key', details }
  }
  if (status === 429) return { error: 'Claude is getting too many requests from this key. Wait a minute, then ask again.', code: 'ai_busy', details }
  if (status === 529 || type === 'overloaded_error') return { error: 'Claude is busy right now. Ask again in a minute.', code: 'ai_busy', details }
  if (status >= 500) return { error: 'Claude isn\'t answering right now. Ask again in a minute.', code: 'ai_down', details }
  if (status === undefined || status === null) return { error: 'The teammate couldn\'t reach Claude. Check the internet connection, then ask again.', code: 'ai_unreachable', details }
  return { error: 'Claude refused this request. Ask again; if it keeps happening, the details say why.', code: 'ai_error', details }
}
