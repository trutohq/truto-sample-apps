import { createElement, useSyncExternalStore } from 'react'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError, type AccountsResponse } from './api'
import { LINK_UNREACHABLE, connectErrorDetails, connectErrorMessage } from './connectError'

// Truto Link's page. The SDK opens it in a full-screen frame and sends no
// message when it has loaded, so a page that can't be reached would leave a
// grey screen with no way out.
const LINK_PAGE = 'https://app.truto.one/connect-account'
const LINK_CHECK_MS = 15_000

// Whether Truto Link's page can be reached. A no-cors request can't read the
// answer, so only a network error or the time limit counts as unreachable:
// any answer at all means the host is up.
export async function checkLinkReachable(fetchImpl: typeof fetch = fetch) {
  try {
    await fetchImpl(LINK_PAGE, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(LINK_CHECK_MS) })
  } catch {
    throw LINK_UNREACHABLE
  }
}

// One Connect window at a time: every Connect and Reconnect button shares this key.
const CONNECT_KEY = ['connect']
export const useConnecting = () => useIsMutating({ mutationKey: CONNECT_KEY }) > 0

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

// An error toast with the plain words and, when there are any, a "Show details"
// button that puts the raw words under them and keeps the toast open.
function errorToast(title: string, message: string, details: string) {
  const id = toast.error(title, {
    description: message,
    action: details
      ? {
          label: 'Show details',
          onClick: (event) => {
            event.preventDefault()
            toast.error(title, {
              id,
              duration: Infinity,
              action: undefined,
              description: createElement(
                'span',
                null,
                message,
                createElement('span', { className: 'mt-2 block font-mono text-[12px] [overflow-wrap:anywhere]' }, details)
              ),
            })
          },
        }
      : undefined,
  })
}

// Opens Truto's Connect UI for an app. With an account id it reconnects that account.
// Under `npm run demo` it puts the app's sample account back instead.
export function useConnect() {
  const client = useQueryClient()
  return useMutation({
    mutationKey: CONNECT_KEY,
    mutationFn: async ({ integration, accountId, label }: { integration: string; accountId?: string; label: string }) => {
      if (client.getQueryData<AccountsResponse>(['accounts'])?.workspace.demo) {
        await api.demoConnect(integration)
        return 'connected'
      }
      try {
        // The Link SDK is large: load it on the first click, not with the page.
        const [{ link_token }, { default: authenticate }] = await Promise.all([
          api.linkToken(accountId),
          import('@truto/truto-link-sdk'),
          checkLinkReachable(),
        ])
        // The SDK adds its frame at once; give it the keyboard, so Tab and Esc work in it.
        const done = authenticate(link_token, { integration, noBack: true })
        document.getElementById('truto-link-iframe')?.focus()
        return await done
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
    onError: (error) =>
      errorToast("Couldn't connect", error.message, error instanceof ConnectError ? error.details : error instanceof ApiError ? error.details || '' : ''),
  })
}

// Every Disconnect button shares this key, so the rows can wait for one.
const DISCONNECT_KEY = ['disconnect']
export const useDisconnecting = () => useIsMutating({ mutationKey: DISCONNECT_KEY }) > 0

// Deletes an app's connected account through Chasewell's server. The row then
// shows Connect, for the same account or a different one.
export function useDisconnect() {
  const client = useQueryClient()
  return useMutation({
    mutationKey: DISCONNECT_KEY,
    mutationFn: ({ accountId }: { integration: string; accountId: string; label: string }) => api.disconnect(accountId),
    onSuccess: (_result, { label }) => {
      toast.success(`Disconnected ${label}`)
      // Settle once the accounts are read again, so the row already shows Connect when it takes the focus.
      return client.invalidateQueries()
    },
    onError: (error) => {
      errorToast("Couldn't disconnect", error.message, error instanceof ApiError ? error.details || '' : '')
      // The account may have changed meanwhile (deleted elsewhere): show what is true now.
      client.invalidateQueries({ queryKey: ['accounts'] })
    },
  })
}
