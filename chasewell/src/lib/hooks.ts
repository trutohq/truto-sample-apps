import { createElement, useSyncExternalStore } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from './api'
import { connectErrorDetails, connectErrorMessage } from './connectError'

// A connect failure: the plain message, and the raw words for "Show details".
class ConnectError extends Error {
  details: string
  constructor(message: string, details: string) {
    super(message)
    this.details = details
  }
}

// True while the media query matches, for example '(min-width: 1440px)'.
export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return () => list.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches
  )
}

export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: api.accounts })
// Kept for 60 s, as the server keeps them: moving between screens shows them at
// once, and older data still shows while it is read again behind the scenes.
export const useCollections = () => useQuery({ queryKey: ['collections'], queryFn: () => api.collections(), staleTime: 60_000 })

// The Refresh button: reads the apps again, past the server's 60 s copy.
export function useRefreshCollections() {
  const client = useQueryClient()
  return () => client.fetchQuery({ queryKey: ['collections'], queryFn: () => api.collections(true), staleTime: 0 }).catch(() => undefined)
}

// The server's record of the Truto calls behind each /api request, read
// again while the drawer is open so a new call shows within a second.
export const useUnderTheHood = (open: boolean) =>
  useQuery({ queryKey: ['under-the-hood'], queryFn: api.underTheHood, enabled: open, refetchInterval: open ? 1000 : false, staleTime: 0 })

// Opens Truto's Connect UI for an app. With an account id it reconnects that account.
export function useConnect() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ integration, accountId, label }: { integration: string; accountId?: string; label: string }) => {
      try {
        // The Link SDK is large: load it on the first click, not with the page.
        const [{ link_token }, { default: authenticate }] = await Promise.all([api.linkToken(accountId), import('@truto/truto-link-sdk')])
        return await authenticate(link_token, { integration, noBack: true })
      } catch (error) {
        // The SDK rejects with "closed" when the user closes the window: not an error.
        if (error === 'closed') return 'closed'
        // Truto's own words stay in the console for whoever debugs it; the toast says it plainly.
        console.error('Connect failed:', error)
        throw new ConnectError(connectErrorMessage(error, label), connectErrorDetails(error))
      }
    },
    onSuccess: (result) => {
      if (result !== 'closed') toast.success('Connected')
      client.invalidateQueries()
    },
    onError: (error) => {
      const details = error instanceof ConnectError ? error.details : ''
      const id = toast.error("Couldn't connect", {
        description: error.message,
        // "Show details" puts the raw words under the plain ones and keeps the toast open.
        action: details
          ? {
              label: 'Show details',
              onClick: (event) => {
                event.preventDefault()
                toast.error("Couldn't connect", {
                  id,
                  duration: Infinity,
                  action: undefined,
                  description: createElement(
                    'span',
                    null,
                    error.message,
                    createElement('span', { className: 'mt-2 block font-mono text-[12px] [overflow-wrap:anywhere]' }, details)
                  ),
                })
              },
            }
          : undefined,
      })
    },
  })
}
