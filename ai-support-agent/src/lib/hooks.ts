// All data fetching and writes for the screens. The screens only render.
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, ApiError, type PostInput } from './api'
import type { AccountsResponse } from './types'

// While Claude writes drafts, the pages ask again every few seconds.
export const POLL_MS = 2000

const invalidateTickets = (client: QueryClient) => Promise.all([client.invalidateQueries({ queryKey: ['inbox'] }), client.invalidateQueries({ queryKey: ['ticket'] })])

export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: api.accounts })

export const useInbox = () =>
  useQuery({
    queryKey: ['inbox'],
    queryFn: api.inbox,
    refetchInterval: (query) => (query.state.data && query.state.data.drafting > 0 ? POLL_MS : false),
  })

export const useTicket = (app: string, id: string) =>
  useQuery({
    queryKey: ['ticket', app, id],
    queryFn: () => api.ticket(app, id),
    refetchInterval: (query) => (query.state.data?.draft.state === 'drafting' ? POLL_MS : false),
  })

// Refresh: the server reads every connected help desk again.
export function useRefresh() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: api.refresh,
    onSettled: () => Promise.all([invalidateTickets(client), client.invalidateQueries({ queryKey: ['accounts'] })]),
  })
}

// Draft again: Claude writes a new draft for the ticket.
export function useRedraft(app: string, id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => api.redraft(app, id),
    onSettled: () => invalidateTickets(client),
  })
}

// Approve and post: sends the reply, as the person approved it, to the help desk.
export function usePost(app: string, id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: PostInput) => api.post(app, id, input),
    onSettled: () => invalidateTickets(client),
  })
}

// Hand to human (or take it back): kept in the app only.
export function useHand(app: string, id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (handed: boolean) => api.hand(app, id, handed),
    onSettled: () => invalidateTickets(client),
  })
}

// Opens Truto Link for an app; with an account id it reconnects that account.
// The link token goes from the server straight to Truto Link: it is never
// shown, kept or logged. In `npm run demo`, Connect puts the sample account back.
export function useConnect() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ integration, accountId }: { integration: string; accountId?: string }): Promise<'connected' | 'closed'> => {
      if (client.getQueryData<AccountsResponse>(['accounts'])?.demo) {
        await api.demoConnect(integration)
        return 'connected'
      }
      const [{ link_token }, { default: authenticate }] = await Promise.all([api.linkToken(accountId), import('@truto/truto-link-sdk')])
      try {
        await authenticate(link_token, { integration })
        return 'connected'
      } catch (error) {
        // The SDK rejects with "closed" when the window is closed: not an error.
        if (error === 'closed') return 'closed'
        if (error === 'blocked') throw new ApiError(0, 'The browser blocked Truto Link\'s window. Allow pop-ups for this page, then try again.', 'link_blocked')
        const details = typeof error === 'string' ? error : error instanceof Error ? error.message : JSON.stringify(error)
        throw new ApiError(0, 'Truto Link couldn\'t finish connecting. Try again.', 'connect_failed', details || null)
      }
    },
    onSuccess: async (result) => {
      await client.invalidateQueries({ queryKey: ['accounts'] })
      if (result === 'connected') {
        await api.refresh().catch(() => {})
        await invalidateTickets(client)
      }
    },
  })
}

export function useDisconnect() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (accountId: string) => api.disconnect(accountId),
    onSettled: () => Promise.all([client.invalidateQueries({ queryKey: ['accounts'] }), invalidateTickets(client)]),
  })
}
