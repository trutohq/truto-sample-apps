// Plain words for a failed Truto call: whose side the problem is on, and what
// to do. Truto's own text goes in `details`, which the page keeps behind "Show details".
import { TrutoApiError } from './truto.mjs'

// `appName` is the help desk the call went to ("Zendesk"), or null for Truto's own calls.
export function plainError(error, appName = null) {
  if (!(error instanceof TrutoApiError)) {
    return { error: 'Something went wrong while reading your tickets. Try again.', code: 'unexpected', details: error?.message || String(error) }
  }
  const details = error.message
  const app = appName || 'The connected app'
  const status = error.status
  // The account's sign-in ended: Truto pauses it until it is connected again.
  if (error.code === 'integrated_account_needs_reauth' || (status === 401 && error.remote)) {
    return { error: `${app} signed the app out. Reconnect it on the Connections page, then press Refresh.`, code: 'app_signed_out', details }
  }
  if (status === 401) {
    return {
      error: 'Truto didn\'t accept the app\'s API token. Check TRUTO_API_TOKEN in the .env file, then restart the app.',
      code: 'truto_token',
      details,
    }
  }
  // Zendesk answers 403 when the signed-in user's role can't do this;
  // Intercom answers 403 when the connection lacks a permission.
  if (status === 403 && error.remote) {
    return {
      error: `${app} didn't give the app the access it needs. Reconnect ${appName || 'it'} on the Connections page as an admin or agent, and allow everything it asks for.`,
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
      error: `${app} isn't answering right now. That's on ${appName || 'the connected app'}'s side, and your tickets are safe. Try again in a few minutes.`,
      code: 'app_down',
      details,
    }
  }
  if (error.network || status >= 500) {
    return { error: 'Truto isn\'t answering right now. Your tickets are safe. Try again in a minute.', code: 'truto_down', details }
  }
  const who = error.remote ? app : 'Truto'
  return { error: `${who} refused this request. Try again; if it keeps happening, the details say why.`, code: 'truto_error', details }
}
