import { describe, expect, test } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { currentLocation, renderApp, setupUser, stubApi } from './fixtures'

const focusedRow = () => document.querySelector('tr[data-focused="true"]')?.getAttribute('data-row') || null

describe('keyboard shortcuts', () => {
  test('J and K move through the rows, Enter opens the customer, Esc closes it', async () => {
    stubApi()
    const user = userEvent.setup()
    renderApp('/collections')
    await screen.findByText('Summit Smiles')
    await user.keyboard('j')
    expect(focusedRow()).toBe('1')
    await user.keyboard('jj')
    expect(focusedRow()).toBe('4')
    await user.keyboard('k')
    expect(focusedRow()).toBe('2')
    await user.keyboard('{Enter}')
    expect(currentLocation()).toBe('/collections?customer=2')
    expect(await screen.findByRole('dialog', { name: 'Pinecrest Implants' })).toBeTruthy()
    // With the panel open, J moves to the next customer and the panel follows.
    await user.keyboard('j')
    expect(currentLocation()).toBe('/collections?customer=4')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(currentLocation()).toBe('/collections'))
  })

  test('shortcuts wait while you type in the search box, and / goes to it', async () => {
    stubApi()
    const user = userEvent.setup()
    renderApp('/collections')
    await screen.findByText('Summit Smiles')
    await user.keyboard('/')
    const search = screen.getByRole('searchbox', { name: 'Search customers' })
    expect(document.activeElement).toBe(search)
    await user.keyboard('jkrc')
    expect((search as HTMLInputElement).value).toBe('jkrc')
    expect(focusedRow()).toBe(null)
  })

  test('R marks the customer as reminded, at once, and C copies the reminder email', async () => {
    const { markReminded } = stubApi()
    const { user, writeText } = setupUser()
    renderApp('/collections')
    await screen.findByText('Summit Smiles')
    await user.keyboard('j')
    await user.keyboard('c')
    await waitFor(() => expect(writeText).toHaveBeenCalled())
    const copied = writeText.mock.calls.at(-1)![0]
    expect(copied).toMatch(/^Subject: Final notice: \$5,120\.00 overdue to Northwind Dental/)
    expect(copied).toMatch(/Invoice #101 for Zirconia crowns \(2 units\)/)

    await user.keyboard('r')
    expect(markReminded).toHaveBeenCalledWith('1')
    // The row shows today's reminder, then a toast confirms it.
    expect(await screen.findByText('Reminder noted for Summit Smiles')).toBeTruthy()
    // A second R the same day writes nothing more.
    await user.keyboard('r')
    expect(markReminded).toHaveBeenCalledTimes(1)
  })

  test('a refused reminder goes back as it was, with HubSpot\'s message', async () => {
    const { markReminded } = stubApi()
    markReminded.mockRejectedValueOnce(new Error('HubSpot did not allow Chasewell to add notes.'))
    const user = userEvent.setup()
    renderApp('/collections')
    await screen.findByText('Summit Smiles')
    await user.keyboard('jr')
    expect(await screen.findByText('Couldn\'t note the reminder for Summit Smiles')).toBeTruthy()
    expect(screen.getByText('HubSpot did not allow Chasewell to add notes.')).toBeTruthy()
    const row = document.querySelector('tr[data-row="1"]')!
    expect(row.textContent).toContain('Never')
  })

  test('? opens the shortcut sheet; G then C goes to Collections, and that C copies nothing', async () => {
    stubApi()
    const { user, writeText } = setupUser()
    renderApp('/')
    await screen.findByText('Chase first')
    await user.keyboard('?')
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await user.keyboard('gc')
    expect(currentLocation()).toBe('/collections')
    await screen.findByRole('searchbox', { name: 'Search customers' })
    // The C of "G then C" is not the copy shortcut.
    expect(writeText).not.toHaveBeenCalled()
    await user.keyboard('jc')
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
  })

  test('⌘K / Ctrl K opens the command menu, which jumps to a customer', async () => {
    stubApi()
    const user = userEvent.setup()
    renderApp('/')
    await screen.findByText('Chase first')
    await user.keyboard('{Control>}k{/Control}')
    const input = await screen.findByPlaceholderText('Type a command or search…')
    await user.type(input, 'Pinecrest')
    await user.keyboard('{Enter}')
    expect(currentLocation()).toBe('/collections?customer=2')
  })

  test('each button with a shortcut names it in its tooltip', async () => {
    stubApi()
    const user = userEvent.setup()
    renderApp('/collections?customer=1')
    const button = await screen.findByRole('button', { name: 'Mark as reminded' })
    await user.hover(button.parentElement!)
    expect((await screen.findAllByText('Note the reminder on the HubSpot contact · R')).length).toBeGreaterThan(0)
  })
})
