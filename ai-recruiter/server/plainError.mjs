// Plain words for a failed Truto call: whose side the problem is on, and what
// to do. Truto's own text goes in `details`, which the page keeps behind
// "Show details". Copied from ai-native-crm, with Ashby's own refusals.
import { AshbyRefusal } from './ats/ashby.mjs'
import { TrutoApiError } from './truto.mjs'

const PERMISSION = /missing_endpoint_permission|permission/i

// `appName` is the app the call went to ("Ashby"), or null for Truto's own calls.
export function plainError(error, appName = null) {
  const app = appName || 'The connected app'
  if (error instanceof AshbyRefusal) {
    if (error.codes.some((c) => PERMISSION.test(c)) || error.messages.some((m) => PERMISSION.test(m))) {
      return {
        error: 'Ashby\'s API key doesn\'t allow this. In Ashby, give the key the permissions the README lists, then try again.',
        code: 'ats_permission',
        details: error.message,
      }
    }
    return { error: `Ashby refused this request: ${error.messages[0] || 'no reason given'}.`, code: 'ats_refused', details: error.message }
  }
  if (!(error instanceof TrutoApiError)) {
    return { error: 'Something went wrong while reading your data. Try again.', code: 'unexpected', details: error?.message || String(error) }
  }
  const details = error.message
  const status = error.status
  const body = error.body && typeof error.body === 'object' ? error.body : {}
  // The account's sign-in ended: Truto pauses it until it is connected again.
  if (error.code === 'integrated_account_needs_reauth' || (status === 401 && error.remote)) {
    return { error: `${app} signed the app out. Reconnect it on the Connections page, then try again.`, code: 'app_signed_out', details }
  }
  if (status === 401) {
    return {
      error: 'Truto didn\'t accept the app\'s API token. Check TRUTO_API_TOKEN in the .env file, then restart the app.',
      code: 'truto_token',
      details,
    }
  }
  // Ashby: an API key without a module permission answers 403 missing_endpoint_permission.
  const ashbyErrors = JSON.stringify(body.errors || body.message || '')
  if (status === 403 && error.remote && appName === 'Ashby' && PERMISSION.test(ashbyErrors)) {
    return {
      error: 'Ashby\'s API key doesn\'t allow this. In Ashby, give the key the permissions the README lists, then try again.',
      code: 'ats_permission',
      details,
    }
  }
  // Google: truto_error_insight.forbidden_error.value.refusal_basis is
  // scopes_missing (truto.one/docs/guides/integrations/google).
  const refusal = body.truto_error_insight?.forbidden_error?.value?.refusal_basis
  if (status === 403 && refusal === 'scopes_missing') {
    return {
      error: `${app} did not give the app all the access it needs. Reconnect ${appName || 'it'} on the Connections page and allow everything it asks for.`,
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
    return {
      error: `${app} isn't answering right now. That's on ${appName || 'the connected app'}'s side, and your data is safe. Try again in a few minutes.`,
      code: 'app_down',
      details,
    }
  }
  if (error.network || status >= 500) {
    return { error: 'Truto isn\'t answering right now. Your data is safe. Try again in a minute.', code: 'truto_down', details }
  }
  const who = error.remote ? app : 'Truto'
  return { error: `${who} refused this request. Try again; if it keeps happening, the details say why.`, code: 'truto_error', details }
}
