import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError, type Connection } from './api'

export const useStatus = () => useQuery({ queryKey: ['status'], queryFn: api.status, staleTime: Infinity })
export const useConnections = () => useQuery({ queryKey: ['connections'], queryFn: api.connections, staleTime: 60_000 })
export const useQuestions = () => useQuery({ queryKey: ['questions'], queryFn: api.questions, staleTime: Infinity })

// Reads every connected app again, past the server's copy.
export function useRefresh() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: api.refresh,
    onSuccess: (connections: Connection[]) => client.setQueryData(['connections'], connections),
  })
}

export const useAsk = () => useMutation({ mutationFn: api.ask })

// Opens Truto Link for one app. Closing its window is not an error.
export function useConnect() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ integration, accountId }: { integration: string; accountId?: string }) => {
      // The Link SDK is large: load it on the first click, not with the page.
      const [{ link_token }, { default: authenticate }] = await Promise.all([api.linkToken(accountId), import('@truto/truto-link-sdk')])
      try {
        await authenticate(link_token, { integration, noBack: true })
        return 'connected'
      } catch (error) {
        if (error === 'closed') return 'closed'
        throw new ApiError("Truto Link couldn't connect the app. Try again.", 'link_failed', error instanceof Error ? error.message : String(error))
      }
    },
    onSuccess: (result) => {
      if (result !== 'closed') client.invalidateQueries({ queryKey: ['connections'] })
    },
  })
}
