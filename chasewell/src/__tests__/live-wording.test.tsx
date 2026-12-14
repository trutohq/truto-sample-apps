import { describe, expect, test, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { api, type Collections } from '@/lib/api'
import { exampleQuestions } from '@/pages/Agent'
import { accountsFixture, collectionsFixture, currentLocation, renderApp, stubApi } from './fixtures'

const today = () => new Date().toISOString()

// Every overdue customer reminded today, except the ones named.
function remindedToday(data: Collections, except: string[] = []) {
  for (const c of data.customers) {
    if (except.includes(c.name)) continue
    c.lastReminder = today()
    c.reminders = [{ id: `n${c.id}`, text: 'Payment reminder sent on today', at: today() }]
  }
  return data
}

describe('the sidebar', () => {
  test('a real workspace shows no "demo"', async () => {
    stubApi()
    renderApp('/')
    expect(await screen.findAllByText('Dental lab')).not.toHaveLength(0)
    expect(screen.queryByText(/demo/)).toBeNull()
  })

  test('the demo shows "demo"', async () => {
    stubApi()
    vi.spyOn(api, 'accounts').mockResolvedValue({ ...accountsFixture, workspace: { ...accountsFixture.workspace, demo: true } })
    renderApp('/')
    expect(await screen.findAllByText('Dental lab · demo')).not.toHaveLength(0)
  })
})

describe('the Overview insight', () => {
  test('starts with the first customer in Chase first who was not reminded today', async () => {
    stubApi()
    // Summit, first in Chase first, was reminded today; Pinecrest was not.
    vi.spyOn(api, 'collections').mockImplementation(async () => remindedToday(collectionsFixture(), ['Pinecrest Implants', 'Riverside Dental']))
    renderApp('/')
    expect(await screen.findByText('Start with Pinecrest Implants, never reminded.')).toBeTruthy()
    expect(screen.queryByText(/Start with Summit/)).toBeNull()
  })

  test('says so when everyone overdue was reminded today, with no link', async () => {
    stubApi()
    vi.spyOn(api, 'collections').mockImplementation(async () => remindedToday(collectionsFixture()))
    renderApp('/')
    const line = await screen.findByText('Everyone overdue was reminded today.')
    expect(within(line.parentElement!).queryByRole('link', { name: /Open/ })).toBeNull()
  })
})

describe('the AI agent\'s example question', () => {
  test('names the first customer in Chase first', async () => {
    stubApi()
    renderApp('/agent')
    expect(await screen.findByText('What does Summit Smiles owe, and for what?')).toBeTruthy()
  })

  test('keeps its place with a loading row while the books load', async () => {
    stubApi()
    let finish!: (data: Collections) => void
    vi.spyOn(api, 'collections').mockImplementation(() => new Promise<Collections>((resolve) => (finish = resolve)))
    renderApp('/agent')
    expect(await screen.findByTestId('question-loading')).toBeTruthy()
    expect(screen.queryByText(/What does .* owe/)).toBeNull()
    finish(collectionsFixture())
    expect(await screen.findByText('What does Summit Smiles owe, and for what?')).toBeTruthy()
    expect(screen.queryByTestId('question-loading')).toBeNull()
  })

  test('follows a live account\'s own data', () => {
    const data = collectionsFixture()
    data.customers = data.customers.map((c, i) => ({ ...c, name: ['Halvorsen Freight', 'Kim & Ortega Law', 'Greenleaf Cafe', 'Barnett Design'][i] }))
    data.chaseFirst = [data.customers[2].id, data.customers[0].id]
    expect(exampleQuestions(data).at(-1)).toBe('What does Greenleaf Cafe owe, and for what?')
    expect(exampleQuestions(data).join(' ')).not.toMatch(/Summit/)
    // Nobody in Chase first: the one who owes most.
    expect(exampleQuestions({ ...data, chaseFirst: [] }).at(-1)).toBe('What does Halvorsen Freight owe, and for what?')
    // No data yet: only the general questions.
    expect(exampleQuestions(undefined)).toHaveLength(2)
  })
})

describe('an unknown address', () => {
  test('shows "Page not found." with a way back to Overview', async () => {
    stubApi()
    const user = userEvent.setup()
    renderApp('/no-such-page')
    expect(await screen.findByText('Page not found.')).toBeTruthy()
    await user.click(screen.getByRole('link', { name: 'Go to Overview' }))
    expect(currentLocation()).toBe('/')
  })
})
