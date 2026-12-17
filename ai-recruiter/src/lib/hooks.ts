// All data fetching and writes for the screens. The screens only render.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from './api'
import type { AccountsResponse } from './types'

export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: api.accounts })
export const useJobs = () => useQuery({ queryKey: ['jobs'], queryFn: api.jobs })
export const useJob = (jobId: string) => useQuery({ queryKey: ['job', jobId], queryFn: () => api.job(jobId) })
export const useApplication = (applicationId: string) =>
  useQuery({ queryKey: ['application', applicationId], queryFn: () => api.application(applicationId) })

export function useSaveMustHaves(jobId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (mustHaves: string[]) => api.saveMustHaves(jobId, mustHaves),
    onSuccess: () => client.invalidateQueries({ queryKey: ['job', jobId] }),
  })
}

// "Score applicants": scores the job's applicants that have no current score.
export function useScoreJob(jobId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => api.scoreJob(jobId),
    onSettled: () => Promise.all([client.invalidateQueries({ queryKey: ['job', jobId] }), client.invalidateQueries({ queryKey: ['application'] })]),
  })
}

export function useScoreOne(applicationId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => api.scoreOne(applicationId),
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: ['application', applicationId] }), client.invalidateQueries({ queryKey: ['job'] })]),
  })
}

// "Advance": the one stage the page shows as next. Writes to the ATS on the click only.
export function useAdvance(applicationId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (stageId: string) => api.advance(applicationId, stageId),
    onSettled: () => Promise.all([client.invalidateQueries({ queryKey: ['application', applicationId] }), client.invalidateQueries({ queryKey: ['job'] })]),
  })
}

export function useAddNote(applicationId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ text, clickId }: { text: string; clickId: string }) => api.addNote(applicationId, text, clickId),
    onSuccess: () => client.invalidateQueries({ queryKey: ['application', applicationId] }),
  })
}

// "Suggest slots": reads the calendars only; nothing is booked or sent.
export function useSuggestSlots(applicationId: string) {
  return useMutation({
    mutationFn: (body: { interviewers: string[]; minutes: number }) =>
      api.slots(applicationId, { ...body, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' }),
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
    onSuccess: () => client.invalidateQueries(),
  })
}

// Disconnect: the server deletes the account and forgets what it kept for it.
export function useDisconnect() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (accountId: string) => api.disconnect(accountId),
    onSettled: () => client.invalidateQueries(),
  })
}
