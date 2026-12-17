// One plain sentence for each failed Truto call: whose side the problem is on,
// and what to do. Truto's own text goes in `details`, which the page keeps
// behind "Show details".
import { TrutoApiError } from './truto.mjs'

// `appName` is the app the call went to ("BambooHR"), or null for Truto's own calls.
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
    return { error: `${app} needs reconnecting. Open Connections and press Reconnect.`, code: 'app_signed_out', details }
  }
  if (status === 401) {
    return { error: 'The Truto API token is wrong. Check TRUTO_API_TOKEN on the server.', code: 'truto_token', details }
  }
  // An account Truto no longer has (deleted in the dashboard): Truto's own 404,
  // not the app's. The helpdesk treats it as not connected.
  if (status === 404 && !error.remote && String(body.message || '').toLowerCase().includes('integrated account')) {
    return { error: `${appName || 'This app'} is not connected. Connect it on the Connections page.`, code: 'not_connected', details }
  }
  // Google asked without read access to Drive: 403 with refusal_basis
  // scopes_missing (truto.one/docs/guides/integrations/google, "Scopes").
  const refusal = body.truto_error_insight?.forbidden_error?.value?.refusal_basis
  if (status === 403 && refusal === 'scopes_missing') {
    return {
      error: `${app} didn't give the helpdesk read access. Reconnect it on the Connections page and allow everything it asks for.`,
      code: 'missing_scope',
      details,
    }
  }
  // A 400 from a link token or Link when the integration has no OAuth app
  // credentials set up in Truto (truto.one/docs, error codes).
  if (error.code === 'app_credentials_not_configured') {
    return {
      error: `Truto has no sign-in set up for ${appName || 'this app'}. Add the app's credentials in the Truto dashboard, then try again.`,
      code: 'app_not_configured',
      details,
    }
  }
  // The free plan allows a set number of Google connections (Google guide, "Free limits").
  if (error.code === 'truto_app_connection_limit') {
    return {
      error: 'Your Truto plan allows no more Google connections. Disconnect one in the Truto dashboard, or change your plan.',
      code: 'connection_limit',
      details,
    }
  }
  // The free plan's Google calls for the month are used (Google guide, "Free limits").
  if (status === 429 && error.code === 'truto_app_call_limit') {
    return { error: `You've used this month's Truto calls for ${appName || 'Google Drive'}.`, code: 'plan_limit', details }
  }
  if (status === 402 || (status === 429 && error.code)) {
    return { error: 'Your Truto plan doesn\'t include this call.', code: 'plan_limit', details }
  }
  if (status === 429) {
    return error.remote
      ? { error: `${app} is busy. Try again in a minute.`, code: 'app_busy', details }
      : { error: 'Truto is busy. Try again in a minute.', code: 'truto_busy', details }
  }
  if (error.timedOut) {
    return { error: `${app} took too long to answer. Try again in a minute.`, code: 'slow', details }
  }
  if (error.remote && status >= 500) {
    return { error: `${app} isn't answering right now. Try again in a few minutes.`, code: 'app_down', details }
  }
  if (error.network || status >= 500) {
    return { error: 'Truto isn\'t answering right now. Try again in a few minutes.', code: 'truto_down', details }
  }
  const who = error.remote ? app : 'Truto'
  return { error: `${who} refused this request. The details say why.`, code: 'truto_error', details }
}
