import { useSyncExternalStore } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from './api'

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
export const useCollections = () => useQuery({ queryKey: ['collections'], queryFn: api.collections })

// The server's record of the Truto calls behind each /api request, read
// again while the drawer is open so a new call shows within a second.
export const useUnderTheHood = (open: boolean) =>
  useQuery({ queryKey: ['under-the-hood'], queryFn: api.underTheHood, enabled: open, refetchInterval: open ? 1000 : false, staleTime: 0 })

// Opens Truto's Connect UI for an app. With an account id it reconnects that account.
export function useConnect() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ integration, accountId }: { integration: string; accountId?: string }) => {
      // The Link SDK is large: load it on the first click, not with the page.
      const [{ link_token }, { default: authenticate }] = await Promise.all([api.linkToken(accountId), import('@truto/truto-link-sdk')])
      try {
        return await authenticate(link_token, { integration, noBack: true })
      } catch (error) {
        // The SDK rejects with "closed" when the user closes the window: not an error.
        if (error === 'closed') return 'closed'
        throw new Error(typeof error === 'string' ? error : (error as Error)?.message || 'The connection did not finish. Try again.')
      }
    },
    onSuccess: (result) => {
      if (result !== 'closed') toast.success('Connected')
      client.invalidateQueries()
    },
    onError: (error) => toast.error('Couldn\'t connect', { description: error.message }),
  })
}
