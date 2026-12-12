import { describe, expect, test, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { hideSecrets, requestsForPage } from '@/components/under-the-hood'
import { api, type ApiRequestRecord, type TrutoCall } from '@/lib/api'
import { currentLocation, renderApp, stubApi } from './fixtures'

const call = (path: string, extra: Partial<TrutoCall> = {}): TrutoCall => ({
  method: 'GET',
  path,
  query: { integrated_account_id: 'acc-qbo', limit: 100 },
  account: { id: 'acc-qbo', app: 'QuickBooks Online' },
  status: 200,
  ok: true,
  retry: false,
  attempt: 1,
  idempotent: false,
  ms: 42,
  records: 3,
  more: false,
  sample: { DocNumber: '1009' },
  ...extra,
})
const request = (id: number, route: string, calls: TrutoCall[]): ApiRequestRecord => ({ id, route, at: new Date().toISOString(), ms: 120, status: 200, calls })

describe('Under the hood', () => {
  test('each page shows the newest request of each of its routes, whatever else came after', () => {
    const requests = [
      request(5, 'POST /api/mcp', [call('/integrated-account/a/mcp')]),
      request(4, 'GET /api/collections', [call('/proxy/invoices')]),
      request(3, 'GET /api/accounts', [call('/integrated-account')]),
      request(2, 'GET /api/collections', [call('/proxy/customers')]),
    ]
    expect(requestsForPage(requests, '/').map((r) => r.id)).toEqual([4])
    expect(requestsForPage(requests, '/collections').map((r) => r.id)).toEqual([4])
    expect(requestsForPage(requests, '/agent').map((r) => r.id)).toEqual([3, 5])
    expect(requestsForPage(requests, '/connections').map((r) => r.id)).toEqual([3])
  })

  test('Collections opened after Overview still shows the calls that loaded it from the cache', async () => {
    stubApi()
    vi.spyOn(api, 'underTheHood').mockResolvedValue({
      requests: [request(7, 'GET /api/collections', [call('/proxy/invoices'), call('/proxy/contacts', { account: { id: 'acc-hubspot', app: 'HubSpot' } })])],
    })
    const user = userEvent.setup()
    renderApp('/')
    await screen.findByText('Chase first')
    await user.keyboard('u')
    const drawer = await screen.findByRole('region', { name: 'Under the hood' })
    await waitFor(() => expect(drawer.textContent).toContain('/proxy/invoices'))
    expect(drawer.textContent).toContain('2 Truto calls')
    expect(drawer.textContent).toContain('2 connected accounts')
    await user.keyboard('gc')
    expect(currentLocation()).toBe('/collections')
    // No new request: the page's data came from the cache.
    expect(api.collections).toHaveBeenCalledTimes(1)
    const again = screen.getByRole('region', { name: 'Under the hood' })
    expect(again.textContent).toContain('GET /api/collections')
    expect(again.textContent).toContain('/proxy/contacts')
  })

  test('shows no secret, even when an answer carries one past the server', async () => {
    stubApi()
    const leaky = call('/integrated-account/a/mcp', {
      method: 'POST',
      query: { note: 'Bearer abc123' },
      sample: { url: 'https://api.truto.one/mcp/abcdef123456', token: 'trtmcp_0123456789', nested: [{ link: 'trtlnk_abcdef' }] },
    })
    expect(JSON.stringify(hideSecrets(leaky))).not.toMatch(/trtmcp_|trtlnk_|\/mcp\/abcdef|Bearer abc/)
    vi.spyOn(api, 'underTheHood').mockResolvedValue({ requests: [request(9, 'POST /api/mcp', [leaky])] })
    const user = userEvent.setup()
    renderApp('/agent')
    await screen.findByText('Connect your agent')
    await user.keyboard('u')
    const drawer = await screen.findByRole('region', { name: 'Under the hood' })
    await waitFor(() => expect(drawer.textContent).toContain('/integrated-account/a/mcp'))
    await user.click(screen.getByRole('button', { name: /integrated-account\/a\/mcp/ }))
    expect(drawer.textContent).toContain('Sample of the answer')
    expect(drawer.textContent).not.toMatch(/trtmcp_|trtlnk_|\/mcp\/abcdef|Bearer abc/)
  })
})
