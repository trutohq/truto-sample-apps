// The screens against stand-in answers from the helpdesk's server.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { App } from '@/App'
import { linkError } from '@/lib/hooks'
import type { AccountsResponse, Answer, InboxItem } from '@/lib/types'

const authenticate = vi.fn()
vi.mock('@truto/truto-link-sdk', () => ({ default: (...args: unknown[]) => authenticate(...args) }))

const accounts = (over: Partial<Record<'hr' | 'handbook', AccountsResponse['apps'][number]['account']>> = {}, demo = false): AccountsResponse => ({
  demo,
  apps: [
    { key: 'hr', integration: 'bamboohr', label: 'BambooHR', description: 'Staff and time off', account: 'hr' in over ? over.hr! : { id: 'ia_hr', status: 'connected' } },
    {
      key: 'handbook',
      integration: 'googledrive',
      label: 'Google Drive',
      description: 'The handbook',
      account: 'handbook' in over ? over.handbook! : { id: 'ia_drive', status: 'connected' },
    },
  ],
})
const employees = {
  employees: [
    { id: '101', name: 'Priya Raman', jobTitle: 'Software Engineer' },
    { id: '102', name: 'Tomasz Kowalczyk', jobTitle: 'Product Designer' },
  ],
}

type Handler = (init: RequestInit | undefined) => Response | Promise<Response>
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function serve(routes: Record<string, Handler | unknown>) {
  const calls: { key: string; body: unknown }[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const key = `${init?.method || 'GET'} ${new URL(String(input), 'http://127.0.0.1').pathname}`
    calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    const route = routes[key]
    if (route === undefined) return json({ error: 'Not found' }, 404)
    return typeof route === 'function' ? (route as Handler)(init) : json(route)
  })
  return calls
}

function open(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.restoreAllMocks()
  authenticate.mockReset()
})

describe('Ask', () => {
  test('asks as the first person, shows the answer with its source, and clears when someone else is chosen', async () => {
    const answer: Answer = { answer: 'Birth parents get 26 weeks.', source: { title: 'Parental leave', url: 'https://docs.google.com/document/d/doc_3/edit' }, sentToHr: false }
    const calls = serve({ 'GET /api/accounts': accounts(), 'GET /api/employees': employees, 'POST /api/ask': answer })
    open('/')
    const user = userEvent.setup()
    const select = await screen.findByLabelText('Asking as')
    expect((select as HTMLSelectElement).value).toBe('101')
    expect(screen.getByText('Priya Raman, Software Engineer')).toBeTruthy()
    expect(screen.getByText('No questions yet.')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'What\'s the parental leave policy?' }))
    expect((screen.getByPlaceholderText('Ask about leave, pay or policy') as HTMLTextAreaElement).value).toBe('What\'s the parental leave policy?')
    await user.click(screen.getByRole('button', { name: 'Send' }))

    expect(await screen.findByText('Birth parents get 26 weeks.')).toBeTruthy()
    expect(screen.getByText('You')).toBeTruthy()
    expect(screen.getByText('HR helpdesk', { selector: 'div' })).toBeTruthy()
    const link = screen.getByRole('link', { name: 'Parental leave' })
    expect(link.getAttribute('href')).toBe('https://docs.google.com/document/d/doc_3/edit')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(calls.find((c) => c.key === 'POST /api/ask')?.body).toEqual({ employeeId: '101', question: 'What\'s the parental leave policy?' })
    expect(screen.queryByRole('button', { name: 'My payslip looks wrong' })).toBeNull()

    await user.selectOptions(select, '102')
    expect(screen.queryByText('Birth parents get 26 weeks.')).toBeNull()
    expect(screen.getByText('No questions yet.')).toBeTruthy()
  })

  test('a question sent to HR says so once', async () => {
    const answers = [
      { answer: 'I don\'t answer pay questions, so I sent yours to HR.', source: null, sentToHr: true },
      { answer: 'Someone will get back to you.', source: null, sentToHr: true },
    ]
    serve({ 'GET /api/accounts': accounts(), 'GET /api/employees': employees, 'POST /api/ask': () => json(answers.shift()) })
    open('/')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'My payslip looks wrong' }))
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('I don\'t answer pay questions, so I sent yours to HR.')).toBeTruthy()
    expect(screen.queryByText('Sent to HR.')).toBeNull()
    // An answer that doesn't say it gets the line.
    await user.type(screen.getByPlaceholderText('Ask about leave, pay or policy'), 'I want to talk to a person{Enter}')
    expect(await screen.findByText('Sent to HR.')).toBeTruthy()
  })

  test('the conversation and the asker stay when you go to HR inbox and back', async () => {
    serve({
      'GET /api/accounts': accounts(),
      'GET /api/employees': employees,
      'GET /api/inbox': { items: [] },
      'POST /api/ask': { answer: 'Ten days.', source: null, sentToHr: false },
    })
    open('/')
    const user = userEvent.setup()
    await user.selectOptions(await screen.findByLabelText('Asking as'), '102')
    await user.type(screen.getByPlaceholderText('Ask about leave, pay or policy'), 'How long is sick leave?{Enter}')
    expect(await screen.findByText('Ten days.')).toBeTruthy()
    await user.click(screen.getByRole('link', { name: 'HR inbox' }))
    expect(await screen.findByText('Nothing for HR yet.')).toBeTruthy()
    await user.click(screen.getByRole('link', { name: 'Ask' }))
    expect(await screen.findByText('Ten days.')).toBeTruthy()
    expect(screen.getByText('How long is sick leave?')).toBeTruthy()
    expect((screen.getByLabelText('Asking as') as HTMLSelectElement).value).toBe('102')
  })

  test('a long word in a question or an answer wraps', async () => {
    const url = `https://example.com/${'a'.repeat(120)}`
    serve({ 'GET /api/accounts': accounts(), 'GET /api/employees': employees, 'POST /api/ask': { answer: url, source: null, sentToHr: false } })
    open('/')
    const user = userEvent.setup()
    await user.type(await screen.findByPlaceholderText('Ask about leave, pay or policy'), `Is ${url} allowed?{Enter}`)
    expect((await screen.findByText(url)).className).toContain('wrap-anywhere')
    expect(screen.getByText(`Is ${url} allowed?`).className).toContain('wrap-anywhere')
  })

  test('BambooHR needs reconnecting: the same sentence as Connections, and the staff list is never asked for', async () => {
    const calls = serve({ 'GET /api/accounts': accounts({ hr: { id: 'ia_hr', status: 'reconnect' } }) })
    open('/')
    expect(await screen.findByText(/BambooHR needs reconnecting\. Open/)).toBeTruthy()
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Connections' })).toBeTruthy()
    expect(calls.some((c) => c.key === 'GET /api/employees')).toBe(false)
  })

  test('while it waits, the button reads Sending…', async () => {
    let release: (r: Response) => void = () => {}
    serve({ 'GET /api/accounts': accounts(), 'GET /api/employees': employees, 'POST /api/ask': () => new Promise<Response>((r) => (release = r)) })
    open('/')
    const user = userEvent.setup()
    await user.type(await screen.findByPlaceholderText('Ask about leave, pay or policy'), 'How long is sick leave?')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByRole('button', { name: 'Sending…' })).toBeTruthy()
    release(json({ answer: 'Ten days.', source: null, sentToHr: false }))
    expect(await screen.findByText('Ten days.')).toBeTruthy()
  })

  test('a failure is one sentence, with the details behind a button', async () => {
    serve({
      'GET /api/accounts': accounts(),
      'GET /api/employees': employees,
      'POST /api/ask': () => json({ error: 'The AI is busy. Try again in a minute.', code: 'ai_busy', details: '529 overloaded' }, 503),
    })
    open('/')
    const user = userEvent.setup()
    await user.type(await screen.findByPlaceholderText('Ask about leave, pay or policy'), 'How long is sick leave?{Enter}')
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('The AI is busy. Try again in a minute.')).toBeTruthy()
    expect(within(alert).queryByText('529 overloaded')).toBeNull()
    await user.click(within(alert).getByRole('button', { name: 'Show details' }))
    expect(within(alert).getByText('529 overloaded')).toBeTruthy()
  })

  test('Drive not connected: the sentence links to Connections', async () => {
    serve({
      'GET /api/accounts': accounts(),
      'GET /api/employees': employees,
      'POST /api/ask': () => json({ error: 'Connect Google Drive to ask about policies.', code: 'not_connected' }, 409),
    })
    open('/')
    const user = userEvent.setup()
    await user.type(await screen.findByPlaceholderText('Ask about leave, pay or policy'), 'Remote work?{Enter}')
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByRole('link', { name: 'Go to Connections' })).toBeTruthy()
  })

  test('BambooHR not connected: one sentence, and the staff list is never asked for', async () => {
    const calls = serve({ 'GET /api/accounts': accounts({ hr: null }) })
    open('/')
    expect(await screen.findByText(/Connect BambooHR first, on the/)).toBeTruthy()
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Connections' })).toBeTruthy()
    expect(calls.some((c) => c.key === 'GET /api/employees')).toBe(false)
  })

  test('the demo says so in the header', async () => {
    serve({ 'GET /api/accounts': accounts({}, true), 'GET /api/employees': employees })
    open('/')
    expect(await screen.findByText('Demo: sample company, canned answers.')).toBeTruthy()
  })
})

describe('HR inbox', () => {
  test('lists the questions with why each is here', async () => {
    const items: InboxItem[] = [
      { id: '2', at: '2026-12-16T10:00:00.000Z', employeeName: 'Tomasz Kowalczyk', question: 'Can I bring my dog?', reason: 'No policy covers it' },
      { id: '1', at: '2026-12-16T09:00:00.000Z', employeeName: 'Priya Raman', question: 'My paycheck is short', reason: 'About pay' },
    ]
    serve({ 'GET /api/accounts': accounts(), 'GET /api/inbox': { items } })
    open('/inbox')
    const table = await screen.findByRole('table')
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['When', 'Who', 'Question', 'Why it\'s here'])
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((r) => within(r).getAllByRole('cell')[3].textContent)).toEqual(['No policy covers it', 'About pay'])
    expect(table.classList.contains('hidden') && table.classList.contains('sm:table')).toBe(true)
    // On a phone, each item is a block with its reason first.
    const list = screen.getByRole('list')
    expect(list.className).toContain('sm:hidden')
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringMatching(/^No policy covers it.*Tomasz Kowalczyk.*Can I bring my dog\?$/),
      expect.stringMatching(/^About pay.*Priya Raman.*My paycheck is short$/),
    ])
  })

  test('empty', async () => {
    serve({ 'GET /api/accounts': accounts(), 'GET /api/inbox': { items: [] } })
    open('/inbox')
    expect(await screen.findByText('Nothing for HR yet.')).toBeTruthy()
  })
})

describe('Connections', () => {
  test('shows each app\'s status and buttons', async () => {
    serve({ 'GET /api/accounts': accounts({ handbook: null, hr: { id: 'ia_hr', status: 'reconnect' } }) })
    open('/connections')
    expect(await screen.findByText('Staff and time off · Needs reconnecting')).toBeTruthy()
    expect(screen.getByText('The handbook · Not connected')).toBeTruthy()
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Reconnect', 'Disconnect', 'Connect'])
  })

  test('Connect opens Truto Link for that app with a link token made for it', async () => {
    authenticate.mockResolvedValue({ result: 'success', integration: 'googledrive' })
    const calls = serve({ 'GET /api/accounts': accounts({ handbook: null }), 'POST /api/link-token': { link_token: 'trtlnk_x' } })
    open('/connections')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(authenticate).toHaveBeenCalledWith('trtlnk_x', { integration: 'googledrive' }))
    expect(calls.find((c) => c.key === 'POST /api/link-token')?.body).toEqual({ integration: 'googledrive' })
  })

  test('Reconnect sends the account', async () => {
    authenticate.mockResolvedValue({ result: 'success', integration: 'bamboohr' })
    const calls = serve({ 'GET /api/accounts': accounts(), 'POST /api/link-token': { link_token: 'trtlnk_x' } })
    open('/connections')
    const user = userEvent.setup()
    await user.click((await screen.findAllByRole('button', { name: 'Reconnect' }))[0])
    await waitFor(() => expect(authenticate).toHaveBeenCalled())
    expect(calls.find((c) => c.key === 'POST /api/link-token')?.body).toEqual({ integration: 'bamboohr', integrated_account_id: 'ia_hr' })
  })

  test('closing Truto Link is not an error; a Link failure is one sentence', async () => {
    authenticate.mockRejectedValueOnce('closed')
    authenticate.mockRejectedValueOnce({ result: 'error', error: 'truto_app_connection_limit', error_type: 'connection_error' })
    serve({ 'GET /api/accounts': accounts({ handbook: null }), 'POST /api/link-token': { link_token: 'trtlnk_x' } })
    open('/connections')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(authenticate).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(await screen.findByRole('button', { name: 'Connect' }))
    expect(await screen.findByText('Your Truto plan allows no more Google connections. Disconnect one in the Truto dashboard, or change your plan.')).toBeTruthy()
  })

  test('Link\'s errors in one sentence', () => {
    expect(linkError({ result: 'error', error: 'app_credentials_not_configured', error_type: 'connection_error' }, 'Google Drive').message).toBe(
      'Truto has no sign-in set up for Google Drive. Add the app\'s credentials in the Truto dashboard, then try again.',
    )
    expect(linkError('blocked', 'BambooHR').code).toBe('link_blocked')
    expect(linkError({ result: 'error', error: 'OAuth failed' }, 'BambooHR').message).toBe('Truto Link couldn\'t finish connecting BambooHR. Try again.')
  })

  test('Disconnect asks first, and Cancel keeps the connection', async () => {
    const calls = serve({ 'GET /api/accounts': accounts(), 'DELETE /api/accounts/ia_hr': { disconnected: 'ia_hr' } })
    open('/connections')
    const user = userEvent.setup()
    await user.click((await screen.findAllByRole('button', { name: 'Disconnect' }))[0])
    const ask = screen.getByRole('group', { name: 'Disconnect BambooHR' })
    expect(within(ask).getByText('Disconnect BambooHR? The helpdesk stops reading it.')).toBeTruthy()
    await user.click(within(ask).getByRole('button', { name: 'Cancel' }))
    expect(calls.some((c) => c.key.startsWith('DELETE'))).toBe(false)

    await user.click(screen.getAllByRole('button', { name: 'Disconnect' })[0])
    await user.click(within(screen.getByRole('group', { name: 'Disconnect BambooHR' })).getByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'DELETE /api/accounts/ia_hr')).toBe(true))
  })

  test('in the demo, Connect puts the sample account back without Truto Link', async () => {
    const calls = serve({ 'GET /api/accounts': accounts({ hr: null }, true), 'POST /api/demo/connect': { connected: 'bamboohr' } })
    open('/connections')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/demo/connect')).toBe(true))
    expect(authenticate).not.toHaveBeenCalled()
    expect(calls.some((c) => c.key === 'POST /api/link-token')).toBe(false)
  })
})
