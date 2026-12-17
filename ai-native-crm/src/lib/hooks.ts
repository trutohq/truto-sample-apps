// All data fetching and writes for the screens. The screens only render.
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, ApiError } from './api'
import type { AccountsResponse } from './types'

// Every query reads the same snapshot on the server: after a write or a
// Refresh, all of them are read again.
const DATA_KEYS = [['today'], ['people'], ['deals']]
const invalidateData = (client: QueryClient) => Promise.all(DATA_KEYS.map((queryKey) => client.invalidateQueries({ queryKey })))

export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: api.accounts })
export const useToday = () => useQuery({ queryKey: ['today'], queryFn: api.today })
export const usePeople = () => useQuery({ queryKey: ['people'], queryFn: api.people })
export const useDeals = () => useQuery({ queryKey: ['deals'], queryFn: api.deals })

// Refresh: the server reads every connected app again (only new Gmail messages).
export function useRefresh() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: api.refresh,
    onSettled: () => Promise.all([invalidateData(client), client.invalidateQueries({ queryKey: ['accounts'] })]),
  })
}

export function useAddContact() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (email: string) => api.addContact(email),
    onSuccess: () => invalidateData(client),
  })
}

export function useAddNote() {
  return useMutation({
    mutationFn: ({ target, id, text }: { target: 'contact' | 'deal'; id: string; text: string }) => api.addNote(target, id, text),
  })
}

export function useChangeStage() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ dealId, stage }: { dealId: string; stage: string }) => api.changeStage(dealId, stage),
    onSettled: () => invalidateData(client),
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
        await invalidateData(client)
      }
    },
  })
}

export function useDisconnect() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (accountId: string) => api.disconnect(accountId),
    onSettled: () => Promise.all([client.invalidateQueries({ queryKey: ['accounts'] }), invalidateData(client)]),
  })
}
