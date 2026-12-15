import { ApiError } from './api'

// What the "Couldn't connect" toast says when Truto Link (or the link token
// before it) fails. SETUP.md section 6 lists the same sentences.
// The Link SDK rejects with 'closed' (not an error, handled before this),
// 'blocked' (the pop-up was blocked), or an Error with Truto's fields on it,
// error_type among them.
const NOT_FINISHED = new Set(['connection_error', 'post_install_error', 'validation_error', 'rapid_form_error'])

// Chasewell's own: Truto Link's page could not be reached, so the window was never opened.
export const LINK_UNREACHABLE = 'link_unreachable'

export function linkErrorType(error: unknown): string | undefined {
  if (typeof error === 'string') return error
  if (error && typeof error === 'object') {
    const fields = error as { error_type?: unknown; error?: unknown; message?: unknown }
    for (const value of [fields.error_type, fields.error, fields.message]) if (typeof value === 'string' && /^[a-z_]+$/.test(value)) return value
  }
  return undefined
}

// The raw words behind the plain message, for the toast's "Show details".
export function connectErrorDetails(error: unknown): string {
  if (error instanceof ApiError) return error.details ?? ''
  if (typeof error === 'string') return error
  if (error instanceof Error) {
    const type = (error as { error_type?: unknown }).error_type
    return typeof type === 'string' && type !== error.message ? `${type}: ${error.message}` : error.message
  }
  try {
    return JSON.stringify(error) ?? ''
  } catch {
    return String(error)
  }
}

export function connectErrorMessage(error: unknown, app: string): string {
  // The link token comes from Chasewell's server, which already words its errors plainly.
  if (error instanceof ApiError) return error.message
  const type = linkErrorType(error)
  if (type === 'invalid_token') return 'The connect link expired. Try Connect again.'
  if (type === 'app_credentials_not_configured') return "This app isn't set up in your Truto environment yet. Install it in the Truto dashboard, then try again."
  if (type && NOT_FINISHED.has(type)) return `${app} didn't finish connecting. Try again; if it keeps happening, check the app's settings in the Truto dashboard.`
  if (type === LINK_UNREACHABLE) return "Truto's Connect window can't be reached. Check your internet connection and try again."
  if (type === 'blocked') return 'Your browser blocked the Connect window. Allow pop-ups for this page, then try again.'
  return `Connecting ${app} didn't work. Try again.`
}
