// All data fetching and writes for the screens. The screens only render.
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, ApiError, type ChatRequest } from './api'
import type { AccountsResponse, Action, Read } from './types'

const refreshAll = (client: QueryClient) =>
  Promise.all([['accounts'], ['threads'], ['activity']].map((queryKey) => client.invalidateQueries({ queryKey })))

export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: api.accounts })
// The listener reads Slack on its own: the lists follow it every 15 s.
export const useThreads = () => useQuery({ queryKey: ['threads'], queryFn: api.threads, refetchInterval: 15_000 })
export const useActivity = () => useQuery({ queryKey: ['activity'], queryFn: api.activity, refetchInterval: 15_000 })

export type ChatTurn =
  | { id: string; who: 'you'; text: string }
  | { id: string; who: 'teammate'; text: string; reads: Read[]; actions: Action[] }
  | { id: string; who: 'error'; error: unknown }

// One chat with the teammate: the turns so far, and send().
export function useChat() {
  const client = useQueryClient()
  const [turns, setTurns] = useState<ChatTurn[]>([])
  const [conversationId, setConversationId] = useState<string | null>(null)
  const send = useMutation({
    mutationFn: (request: Omit<ChatRequest, 'conversation_id'>) => api.chat({ ...request, conversation_id: conversationId }),
    onMutate: (request) => setTurns((t) => [...t, { id: `you-${t.length}`, who: 'you', text: request.text }]),
    onSuccess: (answer) => {
      setConversationId(answer.conversation_id)
      setTurns((t) => [...t, { id: `teammate-${t.length}`, who: 'teammate', text: answer.text, reads: answer.reads, actions: answer.actions }])
    },
    onError: (error) => setTurns((t) => [...t, { id: `error-${t.length}`, who: 'error', error }]),
    onSettled: () => client.invalidateQueries({ queryKey: ['activity'] }),
  })
  const reset = () => {
    setTurns([])
    setConversationId(null)
  }
  return { turns, send, reset }
}

// Confirm or Cancel one write. Answers the action as it is now.
export function useDecide() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'confirm' | 'cancel' }) => (decision === 'confirm' ? api.confirm(id) : api.cancel(id)),
    onSettled: () => client.invalidateQueries({ queryKey: ['activity'] }),
  })
}

export function useResumeListening() {
  const client = useQueryClient()
  return useMutation({ mutationFn: api.resumeListening, onSettled: () => refreshAll(client) })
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
    onSettled: () => refreshAll(client),
  })
}

export function useDisconnect() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (accountId: string) => api.disconnect(accountId),
    onSettled: () => refreshAll(client),
  })
}
