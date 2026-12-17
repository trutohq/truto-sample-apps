// All data fetching and writes for the screens. The screens only render.
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, ApiError } from './api'
import type { AccountsResponse, MeetingView } from './types'

const meetingKey = (id: string) => ['meeting', id]

export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: api.accounts })
export const useMeetings = () => useQuery({ queryKey: ['meetings'], queryFn: api.meetings })
export const useMeeting = (id: string) => useQuery({ queryKey: meetingKey(id), queryFn: () => api.meeting(id) })
export const useDemoTranscripts = () => useQuery({ queryKey: ['demo-transcripts'], queryFn: api.demoTranscripts, staleTime: Infinity })

// Each write on a meeting answers the meeting as it is now: show that, and
// read the list again for its status column.
function setView(client: QueryClient, id: string, view: MeetingView) {
  client.setQueryData(meetingKey(id), view)
  return client.invalidateQueries({ queryKey: ['meetings'] })
}

export function useSaveTranscript(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ text, source, name }: { text: string; source: 'paste' | 'upload' | 'demo'; name?: string }) => api.saveTranscript(id, text, source, name),
    onSuccess: (view) => setView(client, id, view),
  })
}

export function usePickDeal(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (dealId: string) => api.pickDeal(id, dealId),
    onSuccess: (view) => setView(client, id, view),
  })
}

export function useSummarize(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => api.summarize(id),
    onSuccess: (view) => setView(client, id, view),
  })
}

// "Apply selected": the server writes only the ticked ids, with the values it stored.
export function useApply(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (changeIds: string[]) => api.apply(id, changeIds),
    onSuccess: (answer) => setView(client, id, answer.view),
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
        if (error === 'blocked') throw new ApiError(0, "The browser blocked Truto Link's window. Allow pop-ups for this page, then try again.", 'link_blocked')
        const details = typeof error === 'string' ? error : error instanceof Error ? error.message : JSON.stringify(error)
        throw new ApiError(0, "Truto Link couldn't finish connecting. Try again.", 'connect_failed', details || null)
      }
    },
    onSuccess: () => client.invalidateQueries(),
  })
}

export function useDisconnect() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (accountId: string) => api.disconnect(accountId),
    onSettled: () => client.invalidateQueries(),
  })
}
