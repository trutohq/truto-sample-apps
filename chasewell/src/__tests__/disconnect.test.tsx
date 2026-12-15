import { describe, expect, test, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { api, ApiError, type AccountsResponse } from '@/lib/api'
import { accountsFixture, renderApp, stubApi } from './fixtures'

const withStatus = (status: string | null): AccountsResponse => ({
  ...accountsFixture,
  apps: accountsFixture.apps.map((a, i) => (i === 0 ? { ...a, account: status ? { id: 'acc-hubspot', status } : null } : a)),
})

async function openConnections(accounts: AccountsResponse = accountsFixture) {
  stubApi()
  const accountsSpy = vi.spyOn(api, 'accounts').mockResolvedValue(accounts)
  const user = userEvent.setup()
  renderApp('/connections')
  await screen.findByRole('heading', { name: 'HubSpot' })
  const row = (label: string) => screen.getByRole('heading', { name: label }).closest('li') as HTMLElement
  return { user, row, accountsSpy }
}

describe('Disconnect', () => {
  test('each connected app has Disconnect, which asks first in plain words', async () => {
    const { user, row } = await openConnections()
    const disconnect = vi.spyOn(api, 'disconnect')
    expect(within(row('HubSpot')).getByRole('button', { name: 'Disconnect' })).toBeTruthy()
    expect(within(row('QuickBooks Online')).getByRole('button', { name: 'Disconnect' })).toBeTruthy()

    await user.click(within(row('HubSpot')).getByRole('button', { name: 'Disconnect' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Disconnect HubSpot?')).toBeTruthy()
    expect(
      within(dialog).getByText("Chasewell stops reading it. Your HubSpot data isn't deleted. You can connect again any time, with the same or a different account.")
    ).toBeTruthy()

    // Cancel sends nothing.
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(disconnect).not.toHaveBeenCalled()
  })

  test('on yes, deletes the account and the row shows Connect', async () => {
    const { user, row, accountsSpy } = await openConnections()
    let finish!: () => void
    const disconnect = vi.spyOn(api, 'disconnect').mockImplementation(
      () => new Promise((resolve) => (finish = () => resolve({ disconnected: 'acc-hubspot' })))
    )
    await user.click(within(row('HubSpot')).getByRole('button', { name: 'Disconnect' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Disconnect' }))
    expect(disconnect).toHaveBeenCalledWith('acc-hubspot')
    // While it runs, every row's buttons wait.
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Disconnect' }).every((b) => (b as HTMLButtonElement).disabled)).toBe(true))

    accountsSpy.mockResolvedValue(withStatus(null))
    finish()
    expect(await screen.findByText('Disconnected HubSpot')).toBeTruthy()
    const connect = await within(row('HubSpot')).findByRole('button', { name: 'Connect' })
    expect((connect as HTMLButtonElement).disabled).toBe(false)
    expect(within(row('HubSpot')).queryByRole('button', { name: 'Disconnect' })).toBeNull()
    expect(within(row('HubSpot')).getByText('Not connected')).toBeTruthy()
    // The keyboard stays on the row: Connect takes the focus.
    await waitFor(() => expect(document.activeElement).toBe(connect))
  })

  test('an error says so in plain words, with Show details, and the row keeps its account', async () => {
    const { user, row } = await openConnections()
    let fail!: () => void
    vi.spyOn(api, 'disconnect').mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          fail = () =>
            reject(
              new ApiError(502, "Truto isn't answering right now. Your data is safe. Try again in a minute.", 'truto_down', 'Truto answered 500 to DELETE /integrated-account/acc-hubspot: Internal server error')
            )
        })
    )
    await user.click(within(row('HubSpot')).getByRole('button', { name: 'Disconnect' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Disconnect' }))
    // The answer comes after the dialog has closed, while Disconnect is off.
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    fail()
    expect(await screen.findByText("Couldn't disconnect")).toBeTruthy()
    expect(screen.getByText("Truto isn't answering right now. Your data is safe. Try again in a minute.")).toBeTruthy()
    // The keyboard goes back to Disconnect, to try again.
    const disconnect = within(row('HubSpot')).getByRole('button', { name: 'Disconnect' }) as HTMLButtonElement
    await waitFor(() => expect(document.activeElement).toBe(disconnect))
    await user.click(screen.getByRole('button', { name: 'Show details' }))
    expect(await screen.findByText('Truto answered 500 to DELETE /integrated-account/acc-hubspot: Internal server error')).toBeTruthy()
    expect(within(row('HubSpot')).getByText('Active')).toBeTruthy()
    expect(disconnect.disabled).toBe(false)
  })

  test('an account that needs reconnecting has Disconnect before Reconnect', async () => {
    const { row } = await openConnections(withStatus('reconnect'))
    const names = within(row('HubSpot'))
      .getAllByRole('button')
      .map((b) => b.textContent)
    expect(names).toEqual(['Disconnect', 'Reconnect'])
  })

  test('an account in any other status (still connecting) can be disconnected too', async () => {
    const { user, row } = await openConnections(withStatus('connecting'))
    const disconnect = vi.spyOn(api, 'disconnect').mockResolvedValue({ disconnected: 'acc-hubspot' })
    expect(within(row('HubSpot')).getByText('Connecting')).toBeTruthy()
    await user.click(within(row('HubSpot')).getByRole('button', { name: 'Disconnect' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(disconnect).toHaveBeenCalledWith('acc-hubspot'))
  })

  test('an app with no account has no Disconnect', async () => {
    const { row } = await openConnections(withStatus(null))
    expect(within(row('HubSpot')).queryByRole('button', { name: 'Disconnect' })).toBeNull()
    expect(within(row('HubSpot')).getByRole('button', { name: 'Connect' })).toBeTruthy()
  })

  test('in the demo, Connect puts the sample account back without opening Truto\'s window', async () => {
    const demo = withStatus(null)
    const { user, row, accountsSpy } = await openConnections({ ...demo, workspace: { ...demo.workspace, demo: true } })
    const demoConnect = vi.spyOn(api, 'demoConnect').mockResolvedValue({ connected: 'hubspot' })
    const linkToken = vi.spyOn(api, 'linkToken')
    accountsSpy.mockResolvedValue({ ...accountsFixture, workspace: { ...accountsFixture.workspace, demo: true } })
    await user.click(within(row('HubSpot')).getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(demoConnect).toHaveBeenCalledWith('hubspot'))
    expect(linkToken).not.toHaveBeenCalled()
    expect(await within(row('HubSpot')).findByText('Active')).toBeTruthy()
    expect(document.getElementById('truto-link-iframe')).toBeNull()
  })
})
