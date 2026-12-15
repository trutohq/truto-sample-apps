// Bugs found by using the app the wrong way on purpose: each test fails on
// the code before its fix.
import { describe, expect, test, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { api, type TrutoCall } from '@/lib/api'
import { collectionsFixture, currentLocation, goBack, renderApp, stubApi } from './fixtures'

describe('the command menu', () => {
  test('a command that matches comes before customers who match', async () => {
    stubApi()
    const user = userEvent.setup()
    renderApp('/')
    await screen.findByText('Chase first')
    await user.keyboard('{Control>}k{/Control}')
    const input = await screen.findByPlaceholderText('Type a command or search…')
    await user.type(input, 're')
    await waitFor(() => expect(document.querySelector('[cmdk-item][data-selected="true"]')).toBeTruthy())
    // Every group shown, in the order on screen: Customers comes last.
    const groups = [...document.querySelectorAll('[cmdk-group]')]
      .filter((g) => !g.hasAttribute('hidden') && g.querySelector('[cmdk-item]'))
      .map((g) => g.querySelector('[cmdk-group-heading]')?.textContent)
    expect(groups).toContain('Customers')
    expect(groups.length).toBeGreaterThan(1)
    expect(groups.at(-1)).toBe('Customers')
    // A customer's own name still finds them.
    await user.clear(input)
    await user.type(input, 'Pinecrest')
    await user.keyboard('{Enter}')
    expect(currentLocation()).toBe('/collections?customer=2')
  })
})

describe('keyboard on Collections', () => {
  test('Enter on a focused button presses that button, not the open-customer shortcut', async () => {
    stubApi()
    const user = userEvent.setup()
    renderApp('/collections')
    await screen.findByText('Summit Smiles')
    await user.keyboard('j')
    screen.getByRole('button', { name: 'Refresh' }).focus()
    await user.keyboard('{Enter}')
    expect(currentLocation()).toBe('/collections')
    await waitFor(() => expect(api.collections).toHaveBeenCalledTimes(2))
  })

  test('Back closes the panel, and never reopens one you closed or walks through each customer you passed', async () => {
    stubApi()
    const user = userEvent.setup()
    renderApp('/collections')
    await screen.findByText('Summit Smiles')
    await user.keyboard('j{Enter}')
    expect(currentLocation()).toBe('/collections?customer=1')
    await user.keyboard('j')
    expect(currentLocation()).toBe('/collections?customer=2')
    // Back closes the panel at once.
    await goBack()
    expect(currentLocation()).toBe('/collections')

    await user.keyboard('{Enter}')
    await screen.findByRole('dialog', { name: 'Pinecrest Implants' })
    await user.keyboard('{Escape}')
    await waitFor(() => expect(currentLocation()).toBe('/collections'))
    // Back after closing does not open it again.
    await goBack()
    expect(currentLocation()).toBe('/collections')
  })

  test('closing the panel gives the keyboard back to the row of the customer shown last', async () => {
    stubApi()
    const user = userEvent.setup()
    renderApp('/collections')
    await screen.findByText('Summit Smiles')
    await user.keyboard('j{Enter}')
    await screen.findByRole('dialog', { name: 'Summit Smiles' })
    await user.keyboard('j')
    await screen.findByRole('dialog', { name: 'Pinecrest Implants' })
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement?.getAttribute('data-row')).toBe('2'))
  })

  test('the suggested tone on the chosen chip is in full colour, not faded', async () => {
    stubApi()
    renderApp('/collections?customer=1')
    const suggested = await screen.findByText('· Suggested')
    expect(suggested.className).toContain('text-accent-foreground')
    expect(suggested.className).not.toMatch(/text-accent-foreground\//)
  })
})

describe('empty data', () => {
  test('with no invoices at all, Overview says so instead of "Every invoice is paid"', async () => {
    stubApi()
    vi.spyOn(api, 'collections').mockResolvedValue({ ...collectionsFixture(), customers: [], chaseFirst: [], invoicesRead: 0 })
    renderApp('/')
    expect(await screen.findByText('No invoices yet.')).toBeTruthy()
    expect(screen.queryByText('Every invoice is paid.')).toBeNull()
  })

  test('with invoices that are all paid, Overview still says no one owes you money', async () => {
    stubApi()
    vi.spyOn(api, 'collections').mockResolvedValue({ ...collectionsFixture(), customers: [], chaseFirst: [], invoicesRead: 12 })
    renderApp('/')
    expect(await screen.findByText('No one owes you money.')).toBeTruthy()
  })

  test('Under the hood says "No connected accounts yet" rather than "0 connected accounts"', async () => {
    stubApi()
    const list: TrutoCall = {
      method: 'GET',
      path: '/integrated-account',
      query: { tenant_id: 'northwind-dental' },
      account: null,
      status: 200,
      ok: true,
      retry: false,
      attempt: 1,
      idempotent: false,
      ms: 15,
      records: 0,
      more: false,
      sample: null,
    } as unknown as TrutoCall
    vi.spyOn(api, 'underTheHood').mockResolvedValue({
      requests: [{ id: 1, route: 'GET /api/accounts', at: new Date().toISOString(), ms: 20, status: 200, calls: [list] }],
    })
    const user = userEvent.setup()
    renderApp('/connections')
    await screen.findByRole('heading', { name: 'Connections' })
    await user.keyboard('u')
    const drawer = await screen.findByRole('region', { name: 'Under the hood' })
    await waitFor(() => expect(drawer.textContent).toContain('1 Truto call'))
    expect(drawer.textContent).toContain('No connected accounts yet')
    expect(drawer.textContent).not.toContain('0 connected accounts')
  })
})
