// Plain words for a failed Truto call: whose side the problem is on, and what
// to do. The raw text (Truto's own message) goes in `details`, which the page
// keeps behind "Show details".
import { TrutoApiError } from './truto.mjs'

// `appName` is the app the call went to ("HubSpot"), or null for Truto's own calls.
export function plainError(error, appName = null) {
  if (!(error instanceof TrutoApiError)) {
    return { error: 'Something went wrong while reading your data. Try again.', code: 'unexpected', details: error?.message || String(error) }
  }
  const details = error.message
  const app = appName || 'The connected app'
  const status = error.status
  // The app's own 401, passed on by Truto: its sign-in ended, not Chasewell's token.
  if (status === 401 && error.remote) {
    return { error: `${app} signed Chasewell out. Reconnect it on the Connections page, then try again.`, code: 'app_signed_out', details }
  }
  if (status === 401) {
    return {
      error: 'Truto didn\'t accept Chasewell\'s API token. Check TRUTO_API_TOKEN in the .env file, then restart Chasewell.',
      code: 'truto_token',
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
  // The app is down or not answering: Truto marks its errors as the app's.
  if (error.remote && status >= 500) {
    return {
      error: `${app} isn't answering right now. That's on ${appName || 'the connected app'}'s side, and your data is safe. Try again in a few minutes.`,
      code: 'app_down',
      details,
    }
  }
  // Truto's own 5xx (for example its plain 500 "Internal server error"), or Truto not reached.
  if (error.network || status >= 500) {
    return { error: 'Truto isn\'t answering right now. Your data is safe. Try again in a minute.', code: 'truto_down', details }
  }
  const who = error.remote ? app : 'Truto'
  return { error: `${who} refused this request. Try again; if it keeps happening, the details say why.`, code: 'truto_error', details }
}
