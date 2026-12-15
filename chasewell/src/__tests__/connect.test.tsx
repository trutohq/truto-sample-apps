import { describe, expect, test, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { api } from '@/lib/api'
import { accountsFixture, currentLocation, renderApp, stubApi } from './fixtures'

// A stand-in for the Link SDK 1.3.6: authenticate() adds its full-screen frame
// to the body at once (as the real one does) and settles when the test says.
const link = vi.hoisted(() => ({ settle: null as null | ((result: unknown) => void), calls: 0 }))
vi.mock('@truto/truto-link-sdk', () => ({
  default: () => {
    link.calls++
    const frame = document.createElement('iframe')
    frame.id = 'truto-link-iframe'
    document.body.appendChild(frame)
    return new Promise((resolve) => {
      link.settle = (result) => {
        frame.remove()
        resolve(result)
      }
    })
  },
}))

const nothingConnected = { ...accountsFixture, apps: accountsFixture.apps.map((a) => ({ ...a, account: null })) }

async function openConnections() {
  stubApi()
  link.settle = null
  link.calls = 0
  vi.spyOn(api, 'accounts').mockResolvedValue(nothingConnected)
  vi.spyOn(api, 'linkToken').mockResolvedValue({ link_token: 'lt-1' })
  const user = userEvent.setup()
  renderApp('/connections')
  const buttons = await screen.findAllByRole('button', { name: 'Connect' })
  return { user, buttons }
}

describe('Connect', () => {
  test('one window at a time: while it is open every Connect button waits', async () => {
    const { user, buttons } = await openConnections()
    await user.click(buttons[0])
    await waitFor(() => expect(document.getElementById('truto-link-iframe')).toBeTruthy())
    for (const button of screen.getAllByRole('button', { name: 'Connect' })) expect((button as HTMLButtonElement).disabled).toBe(true)
    link.settle!('closed')
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Connect' }).every((b) => !(b as HTMLButtonElement).disabled)).toBe(true))
    expect(link.calls).toBe(1)
  })

  test('the window gets the keyboard, and the page behind it takes no shortcuts', async () => {
    const { user, buttons } = await openConnections()
    await user.click(buttons[0])
    await waitFor(() => expect(document.getElementById('truto-link-iframe')).toBeTruthy())
    expect(document.activeElement).toBe(document.getElementById('truto-link-iframe'))
    const theme = document.documentElement.className
    // Keys sent to the page while the window is open: theme, help, go to Overview, command menu.
    document.body.focus()
    await user.keyboard('t?go{Control>}k{/Control}')
    expect(document.documentElement.className).toBe(theme)
    expect(currentLocation()).toBe('/connections')
    expect(screen.queryByRole('dialog')).toBeNull()
    link.settle!('closed')
    await waitFor(() => expect(document.getElementById('truto-link-iframe')).toBeNull())
  })

  test("when Truto Link's page can't be reached, says so and never opens the window", async () => {
    const { user, buttons } = await openConnections()
    const realFetch = globalThis.fetch
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) =>
      String(input).startsWith('https://app.truto.one/') ? Promise.reject(new TypeError('Failed to fetch')) : realFetch(input, init)
    )
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await user.click(buttons[0])
    expect(await screen.findByText("Truto's Connect window can't be reached. Check your internet connection and try again.")).toBeTruthy()
    expect(fetchSpy).toHaveBeenCalledWith('https://app.truto.one/connect-account', expect.objectContaining({ mode: 'no-cors' }))
    expect(link.calls).toBe(0)
    expect(document.getElementById('truto-link-iframe')).toBeNull()
  })

  test('when the page answers, Connect opens the window', async () => {
    const { user, buttons } = await openConnections()
    // A live host answers a no-cors request with an empty, unreadable answer.
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }))
    await user.click(buttons[1])
    await waitFor(() => expect(link.calls).toBe(1))
    expect(fetchSpy).toHaveBeenCalledWith('https://app.truto.one/connect-account', expect.objectContaining({ mode: 'no-cors' }))
    link.settle!('closed')
  })
})
