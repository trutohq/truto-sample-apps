// All data fetching and writes for the screens. The screens only render.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from './api'
import type { AccountsResponse } from './types'

export { useConversation } from './conversation'

export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: api.accounts })
export const useEmployees = (enabled = true) => useQuery({ queryKey: ['employees'], queryFn: api.employees, enabled })
export const useInbox = () => useQuery({ queryKey: ['inbox'], queryFn: api.inbox })

// What Truto Link's error means, in one sentence. Link rejects with "closed",
// "blocked", or { result: "error", error, error_type } (the SDK's README).
export function linkError(error: unknown, label: string): ApiError {
  if (error === 'blocked') return new ApiError(0, 'The browser blocked Truto Link\'s window. Allow pop-ups for this page, then try again.', 'link_blocked')
  const details = typeof error === 'string' ? error : error instanceof Error ? error.message : JSON.stringify(error)
  if (/app_credentials_not_configured/.test(details)) {
    return new ApiError(0, `Truto has no sign-in set up for ${label}. Add the app's credentials in the Truto dashboard, then try again.`, 'app_not_configured', details)
  }
  if (/truto_app_connection_limit/.test(details)) {
    return new ApiError(0, 'Your Truto plan allows no more Google connections. Disconnect one in the Truto dashboard, or change your plan.', 'connection_limit', details)
  }
  return new ApiError(0, `Truto Link couldn't finish connecting ${label}. Try again.`, 'connect_failed', details || null)
}

// Opens Truto Link for one app; with an account id it reconnects that account.
// The link token goes from the server straight to Truto Link: it is never
// shown, kept or logged. In `npm run demo`, Connect puts the sample account back.
export function useConnect() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ integration, label, accountId }: { integration: string; label: string; accountId?: string }): Promise<'connected' | 'closed'> => {
      if (client.getQueryData<AccountsResponse>(['accounts'])?.demo) {
        await api.demoConnect(integration)
        return 'connected'
      }
      const [{ link_token }, { default: authenticate }] = await Promise.all([api.linkToken(integration, accountId), import('@truto/truto-link-sdk')])
      try {
        await authenticate(link_token, { integration })
        return 'connected'
      } catch (error) {
        // Closing the window is not an error.
        if (error === 'closed') return 'closed'
        throw linkError(error, label)
      }
    },
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: ['accounts'] }), client.invalidateQueries({ queryKey: ['employees'] })]),
  })
}

export function useDisconnect() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (accountId: string) => api.disconnect(accountId),
    onSettled: () => Promise.all([client.invalidateQueries({ queryKey: ['accounts'] }), client.invalidateQueries({ queryKey: ['employees'] })]),
  })
}
