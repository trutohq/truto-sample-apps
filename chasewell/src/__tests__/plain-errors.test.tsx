import { describe, expect, test, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { api, ApiError } from '@/lib/api'
import { connectErrorDetails, connectErrorMessage } from '@/lib/connectError'
import { accountsFixture, collectionsFixture, renderApp, stubApi } from './fixtures'

const APP_DOWN = "HubSpot isn't answering right now. That's on HubSpot's side, and your data is safe. Try again in a few minutes."

describe('when the collections cannot load', () => {
  test('the page says it plainly, with the raw answer behind Show details', async () => {
    stubApi()
    vi.spyOn(api, 'collections').mockRejectedValue(new ApiError(502, APP_DOWN, 'app_down', 'Truto answered 503 to GET /proxy/contacts: The connected app answered 503'))
    renderApp('/')
    expect(await screen.findByText(APP_DOWN)).toBeTruthy()
    expect(screen.queryByText(/Truto answered 503/)).toBeNull()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Show details' }))
    expect(screen.getByText('Truto answered 503 to GET /proxy/contacts: The connected app answered 503')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Hide details' }))
    expect(screen.queryByText(/Truto answered 503/)).toBeNull()
  })

  test('no Show details when the server sent none', async () => {
    stubApi()
    vi.spyOn(api, 'collections').mockRejectedValue(new ApiError(0, "Chasewell's server is not reachable. Check that it is running."))
    renderApp('/')
    expect(await screen.findByText(/server is not reachable/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Show details' })).toBeNull()
  })
})

describe('when some reminder history could not load', () => {
  test('the page shows the data and says how many customers miss it', async () => {
    stubApi()
    vi.spyOn(api, 'collections').mockImplementation(async () => ({ ...collectionsFixture(), remindersMissing: 3 }))
    renderApp('/collections')
    expect(await screen.findByText(/Couldn't load the reminder history for 3 customers\./)).toBeTruthy()
  })

  test('one customer is said in the singular', async () => {
    stubApi()
    vi.spyOn(api, 'collections').mockImplementation(async () => ({ ...collectionsFixture(), remindersMissing: 1 }))
    renderApp('/')
    expect(await screen.findByText(/Couldn't load the reminder history for 1 customer\./)).toBeTruthy()
  })

  // Summit Smiles has never been reminded as far as Chasewell can read, but its notes failed to load.
  const missingSummit = () => {
    const data = collectionsFixture()
    return { ...data, remindersMissing: 1, customers: data.customers.map((c) => (c.id === '1' ? { ...c, historyUnavailable: true } : c)) }
  }

  test('the note sits above the table, and the customer shows Unavailable, not Never', async () => {
    stubApi()
    vi.spyOn(api, 'collections').mockImplementation(async () => missingSummit())
    renderApp('/collections')
    const note = await screen.findByText(/Couldn't load the reminder history for 1 customer\./)
    const firstRow = (await screen.findAllByText('Summit Smiles'))[0]
    expect(note.compareDocumentPosition(firstRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getAllByText(/^(Unavailable|Reminder history unavailable)$/).length).toBeGreaterThan(0)
    // Pinecrest's notes loaded and hold none: it still says Never.
    expect(screen.getAllByText(/^(Never|Never reminded)$/).length).toBeGreaterThan(0)
  })

  test('Not reminded leaves out a customer whose history could not load', async () => {
    stubApi()
    vi.spyOn(api, 'collections').mockImplementation(async () => missingSummit())
    renderApp('/collections')
    await screen.findAllByText('Summit Smiles')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Not reminded' }))
    await waitFor(() => expect(screen.queryAllByText('Summit Smiles')).toHaveLength(0))
    expect(screen.getAllByText('Pinecrest Implants').length).toBeGreaterThan(0)
  })

  test('nothing is said when all of it loaded', async () => {
    stubApi()
    renderApp('/')
    await screen.findAllByText('Dental lab')
    await waitFor(() => expect(api.collections).toHaveBeenCalled())
    expect(screen.queryByText(/reminder history/)).toBeNull()
  })
})

describe('Refresh', () => {
  test('reads the apps again, past the server\'s 60 s copy', async () => {
    stubApi()
    renderApp('/')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(api.collections).toHaveBeenCalledWith(true))
  })

  for (const path of ['/', '/collections']) {
    test(`Try again on ${path} reads the apps again too, like Refresh`, async () => {
      stubApi()
      const fixture = collectionsFixture()
      vi.spyOn(api, 'collections').mockImplementation(async (fresh?: boolean) => {
        if (fresh) return fixture
        throw new ApiError(502, APP_DOWN, 'app_down')
      })
      renderApp(path)
      const user = userEvent.setup()
      await user.click(await screen.findByRole('button', { name: 'Try again' }))
      await waitFor(() => expect(api.collections).toHaveBeenCalledWith(true))
      expect((await screen.findAllByText('Summit Smiles')).length).toBeGreaterThan(0)
    })
  }
})

describe('the "Couldn\'t connect" toast', () => {
  test('words each Truto Link error plainly', () => {
    const typed = (error_type: string) => Object.assign(new Error(error_type), { error_type })
    expect(connectErrorMessage(typed('invalid_token'), 'HubSpot')).toBe('The connect link expired. Try Connect again.')
    expect(connectErrorMessage(typed('app_credentials_not_configured'), 'HubSpot')).toBe(
      "This app isn't set up in your Truto environment yet. Install it in the Truto dashboard, then try again."
    )
    for (const type of ['connection_error', 'post_install_error', 'validation_error', 'rapid_form_error']) {
      expect(connectErrorMessage(typed(type), 'QuickBooks Online')).toBe(
        "QuickBooks Online didn't finish connecting. Try again; if it keeps happening, check the app's settings in the Truto dashboard."
      )
    }
    expect(connectErrorMessage('blocked', 'HubSpot')).toBe('Your browser blocked the Connect window. Allow pop-ups for this page, then try again.')
    expect(connectErrorMessage(new Error('[GET] "https://api.truto.one/link-token/integration?": 400'), 'HubSpot')).toBe("Connecting HubSpot didn't work. Try again.")
    // The link token comes from Chasewell's server, whose words are plain already.
    expect(connectErrorMessage(new ApiError(502, APP_DOWN, 'app_down'), 'HubSpot')).toBe(APP_DOWN)
  })

  test('shows the plain words when the link token fails, and keeps the raw error in the console', async () => {
    stubApi()
    vi.spyOn(api, 'accounts').mockResolvedValue({ ...accountsFixture, apps: accountsFixture.apps.map((a) => ({ ...a, account: null })) })
    const raw = new ApiError(502, "Truto isn't answering right now. Your data is safe. Try again in a minute.", 'truto_down')
    vi.spyOn(api, 'linkToken').mockRejectedValue(raw)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    renderApp('/connections')
    const user = userEvent.setup()
    await user.click((await screen.findAllByRole('button', { name: 'Connect' }))[0])
    expect(await screen.findByText("Couldn't connect")).toBeTruthy()
    expect(await screen.findByText("Truto isn't answering right now. Your data is safe. Try again in a minute.")).toBeTruthy()
    expect(consoleError).toHaveBeenCalledWith('Connect failed:', raw)
  })

  test('Show details on the toast shows the raw words', async () => {
    stubApi()
    vi.spyOn(api, 'accounts').mockResolvedValue({ ...accountsFixture, apps: accountsFixture.apps.map((a) => ({ ...a, account: null })) })
    const raw = new ApiError(502, "Truto isn't answering right now. Your data is safe. Try again in a minute.", 'truto_down', 'Truto answered 503 to POST /link-token')
    vi.spyOn(api, 'linkToken').mockRejectedValue(raw)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    renderApp('/connections')
    const user = userEvent.setup()
    await user.click((await screen.findAllByRole('button', { name: 'Connect' }))[0])
    // Toasts from earlier tests may still be on screen: wait for this one's button.
    await waitFor(() => expect(api.linkToken).toHaveBeenCalled())
    expect(screen.queryByText('Truto answered 503 to POST /link-token')).toBeNull()
    await user.click(await screen.findByRole('button', { name: 'Show details' }))
    const details = await screen.findByText('Truto answered 503 to POST /link-token')
    // The same toast stays open, with the plain words above the raw ones.
    const toast = details.closest('[data-sonner-toast]') as HTMLElement
    expect(within(toast).getByText("Couldn't connect")).toBeTruthy()
    expect(within(toast).getByText(/Truto isn't answering right now/)).toBeTruthy()
  })

  test('raw words of a Truto Link error keep its type', () => {
    expect(connectErrorDetails(Object.assign(new Error('Token expired'), { error_type: 'invalid_token' }))).toBe('invalid_token: Token expired')
    expect(connectErrorDetails('blocked')).toBe('blocked')
    expect(connectErrorDetails(new ApiError(502, 'plain', 'truto_down'))).toBe('')
  })
})
