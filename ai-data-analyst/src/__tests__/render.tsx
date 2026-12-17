import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'
import { App } from '@/App'

type Handler = (body: unknown) => { status?: number; json: unknown }

// Answers the page's /api calls from the given handlers, by "METHOD /path".
export function stubApi(routes: Record<string, unknown>) {
  const calls: { method: string; path: string; body: unknown }[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = String(input)
    const method = init?.method || 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ method, path, body })
    const route = routes[`${method} ${path}`]
    if (route === undefined) return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 })
    // A route is a handler, a full answer ({ status?, json }) or the JSON alone.
    const full = typeof route === 'function' ? (route as Handler)(body) : route && typeof route === 'object' && 'json' in route ? (route as { status?: number; json: unknown }) : { json: route }
    const { status = 200, json } = full
    return new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } })
  })
  return calls
}

export function renderApp(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

export const APPS = [
  { integration: 'hubspot', label: 'HubSpot', description: 'Deals and companies' },
  { integration: 'stripe', label: 'Stripe', description: 'Payments and revenue' },
  { integration: 'zendesk', label: 'Zendesk', description: 'Support tickets' },
]
