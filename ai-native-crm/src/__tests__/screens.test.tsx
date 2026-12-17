// The screens against stand-in answers from the app's server: sample data,
// empty accounts, a disconnected app, errors, slow answers and huge lists.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, test, vi } from 'vitest'
import { App } from '@/App'
import type { AccountsResponse, Deal, DealsResponse, Meta, PeopleResponse, Person, TodayResponse } from '@/lib/types'

const meta = (over: Partial<Meta> = {}): Meta => ({
  refreshedAt: '2026-12-17T09:00:00.000Z',
  problems: [],
  capped: [],
  connected: { hubspot: true, gmail: true, calendar: true },
  emailWindowStart: '2026-11-17T09:00:00.000Z',
  emailWindowLabel: '17 Nov 2026',
  ...over,
})

const person = (over: Partial<Person> = {}): Person => ({
  key: 'hubspot-1',
  contactId: '1',
  name: 'Ada Brook',
  email: 'ada@northwind.io',
  company: 'Northwind',
  inHubSpot: true,
  emails: [{ id: 'm1', subject: 'Pilot terms', at: '2026-12-10T10:00:00.000Z', direction: 'received' }],
  meetings: [],
  lastEmail: '2026-12-10T10:00:00.000Z',
  nextMeeting: null,
  lastTouch: '2026-12-10T10:00:00.000Z',
  ...over,
})

const deal = (over: Partial<Deal> = {}): Deal => ({
  id: 'd1',
  name: 'Northwind pilot',
  company: 'Northwind',
  contacts: ['Ada Brook'],
  stage: 'qualifiedtobuy',
  stageLabel: 'Qualified to buy',
  pipeline: 'default',
  stages: [
    { id: 'qualifiedtobuy', label: 'Qualified to buy' },
    { id: 'contractsent', label: 'Contract sent' },
  ],
  amount: 12000,
  open: true,
  lastTouch: '2026-11-30T10:00:00.000Z',
  daysQuiet: 17,
  nextMeeting: null,
  goingCold: true,
  ...over,
})

const suggested = person({ key: 'email-tom@gmail.com', contactId: null, name: 'Tom Becker', email: 'tom@gmail.com', company: null, inHubSpot: false, why: '3 emails in the last 30 days' })

const accounts: AccountsResponse = {
  demo: false,
  apps: [
    { key: 'hubspot', integration: 'hubspot', label: 'HubSpot', description: 'Contacts, companies and deals', account: { id: 'acct-hubspot', status: 'connected' } },
    { key: 'gmail', integration: 'gmail', label: 'Gmail', description: 'Recent email', account: { id: 'acct-gmail', status: 'reconnect' } },
    { key: 'calendar', integration: 'googlecalendar', label: 'Google Calendar', description: 'Meetings', account: null },
  ],
}

const today = (over: Partial<TodayResponse> = {}): TodayResponse => ({
  ...meta(),
  meetings: [{ id: 'e1', title: 'Pricing call', start: '2026-12-18T15:00:00.000Z', with: [{ name: 'Ada Brook', email: 'ada@northwind.io' }] }],
  goingCold: [deal()],
  suggested: [suggested],
  coldCheck: { ok: true, reason: null },
  ...over,
})

type Handler = (init: RequestInit | undefined, url: string) => Response | Promise<Response>
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

// A stand-in for the app's own server, by "METHOD /path".
function serve(routes: Record<string, Handler | unknown>) {
  const calls: { key: string; body: unknown }[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const key = `${init?.method || 'GET'} ${new URL(url, 'http://127.0.0.1').pathname}`
    calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    const route = routes[key]
    if (route === undefined) return json({ error: 'Not found' }, 404)
    return typeof route === 'function' ? (route as Handler)(init, url) : json(route)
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
    </QueryClientProvider>
  )
}

describe('Today', () => {
  test('shows meetings, deals going cold and people to add', async () => {
    serve({ 'GET /api/accounts': accounts, 'GET /api/today': today() })
    open('/')
    expect(await screen.findByText(/Pricing call/)).toBeTruthy()
    expect(screen.getByText('· Ada Brook')).toBeTruthy()
    expect(screen.getByText('Northwind pilot')).toBeTruthy()
    expect(screen.getByText(/quiet for 17 days/)).toBeTruthy()
    expect(screen.getByText('Tom Becker')).toBeTruthy()
    expect(screen.getByText(/3 emails in the last 30 days/)).toBeTruthy()
  })

  test('empty accounts: every section says what to connect', async () => {
    const empty = meta({
      connected: { hubspot: false, gmail: false, calendar: false },
      emailWindowStart: null,
      emailWindowLabel: null,
      problems: [
        { app: 'hubspot', label: 'HubSpot', code: 'not_connected', error: 'Connect HubSpot on the Connections page.' },
        { app: 'gmail', label: 'Gmail', code: 'not_connected', error: 'Connect Gmail on the Connections page.' },
        { app: 'calendar', label: 'Google Calendar', code: 'not_connected', error: 'Connect Google Calendar on the Connections page.' },
      ],
    })
    serve({
      'GET /api/accounts': accounts,
      'GET /api/today': { ...empty, meetings: [], goingCold: [], suggested: [], coldCheck: { ok: false, reason: 'Connect Gmail and Google Calendar to see which deals are going cold.' } },
    })
    open('/')
    expect(await screen.findByText('Connect Google Calendar to see your meetings.')).toBeTruthy()
    expect(screen.getByText('Connect HubSpot to see your deals.')).toBeTruthy()
    expect(screen.getByText(/Connect HubSpot, and Gmail or Google Calendar/)).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Go to Connections' })).toHaveLength(3)
  })

  test('connected but nothing found: plain empty sentences', async () => {
    serve({ 'GET /api/accounts': accounts, 'GET /api/today': today({ meetings: [], goingCold: [], suggested: [] }) })
    open('/')
    expect(await screen.findByText('No meetings in the next 7 days.')).toBeTruthy()
    expect(screen.getByText(/No open deal has gone 14 days/)).toBeTruthy()
    expect(screen.getByText(/Everyone you emailed or met in the last 30 days is in HubSpot/)).toBeTruthy()
  })

  test('a disconnected app: the others still show, with a sentence for the one that failed', async () => {
    serve({
      'GET /api/accounts': accounts,
      'GET /api/today': today({
        ...meta({ connected: { hubspot: true, gmail: false, calendar: true } }),
        problems: [{ app: 'gmail', label: 'Gmail', code: 'needs_reconnect', error: 'Reconnect Gmail on the Connections page.' }],
        coldCheck: { ok: false, reason: 'Connect Gmail and Google Calendar to see which deals are going cold.' },
        goingCold: [],
      }),
    })
    open('/')
    const alert = await screen.findByText(/Reconnect Gmail on the Connections page/)
    expect(within(alert.closest('[role=alert]') as HTMLElement).getByRole('link', { name: 'Go to Connections' })).toBeTruthy()
    expect(screen.getByText(/Pricing call/)).toBeTruthy()
  })

  test('HubSpot not connected: no claim that no deal is going cold', async () => {
    serve({
      'GET /api/accounts': accounts,
      'GET /api/today': today({
        ...meta({ connected: { hubspot: false, gmail: true, calendar: true } }),
        problems: [{ app: 'hubspot', label: 'HubSpot', code: 'not_connected', error: 'Connect HubSpot on the Connections page.' }],
        goingCold: [],
        suggested: [],
      }),
    })
    open('/')
    expect(await screen.findByText('Connect HubSpot to see your deals.')).toBeTruthy()
    expect(screen.queryByText(/No open deal has gone 14 days/)).toBeNull()
  })

  test('a short email read says why no deal is marked cold', async () => {
    const reason = 'Emails read back to 10 Dec 2026 only, which is less than 14 days, so no deal is marked as going cold.'
    serve({ 'GET /api/accounts': accounts, 'GET /api/today': today({ coldCheck: { ok: false, reason }, goingCold: [] }) })
    open('/')
    expect(await screen.findByText(reason)).toBeTruthy()
  })

  test('a slow answer shows Loading… until it comes', async () => {
    let answer: (r: Response) => void = () => {}
    serve({ 'GET /api/accounts': accounts, 'GET /api/today': () => new Promise<Response>((resolve) => (answer = resolve)) })
    open('/')
    expect(screen.getByRole('status').textContent).toBe('Loading…')
    answer(json(today()))
    expect(await screen.findByText(/Pricing call/)).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  // The server turns each Truto refusal into a plain sentence (server/plainError.mjs).
  const failures: [string, number, unknown][] = [
    ['401: Truto refused the API token', 502, { error: 'Truto refused the API token. Check TRUTO_API_TOKEN in .env.', code: 'truto_token', details: 'Unauthorized', truto_status: 401 }],
    ['402: the plan limit', 502, { error: 'Your Truto plan has run out of calls for now.', code: 'plan_limit', details: 'free_plan_call_limit', truto_status: 402 }],
    ['429: too many calls', 502, { error: 'Truto is busy. Wait a minute, then press Refresh.', code: 'truto_busy', details: 'Too many requests', truto_status: 429 }],
    ['500: Truto failed', 502, { error: 'Truto had a problem. Try again in a few minutes.', code: 'truto_down', details: 'Internal Server Error', truto_status: 500 }],
    ['the app\'s server failed', 500, { error: 'Something went wrong in the app. Try again.', code: 'unexpected', details: 'TypeError: x is undefined' }],
  ]
  for (const [name, status, body] of failures) {
    test(`${name}: the sentence, details behind a button, and Try again`, async () => {
      let fail = true
      serve({ 'GET /api/accounts': accounts, 'GET /api/today': () => (fail ? json(body, status) : json(today())) })
      open('/')
      const { error, details } = body as { error: string; details: string }
      const alert = (await screen.findByText(error)).closest('[role=alert]') as HTMLElement
      expect(within(alert).queryByText(details)).toBeNull()
      await userEvent.click(within(alert).getByRole('button', { name: 'Show details' }))
      expect(within(alert).getByText(details)).toBeTruthy()
      fail = false
      await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
      expect(await screen.findByText(/Pricing call/)).toBeTruthy()
    })
  }

  test('the app\'s server not answering', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    open('/')
    expect(await screen.findByText(/The app's server isn't answering/)).toBeTruthy()
  })

  test('Add to HubSpot writes once and the person leaves the list', async () => {
    let added = false
    const calls = serve({
      'GET /api/accounts': accounts,
      'GET /api/today': () => json(today({ suggested: added ? [] : [suggested] })),
      'POST /api/contacts': () => {
        added = true
        return json({ contact: { id: '99' } })
      },
    })
    open('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Add to HubSpot' }))
    await waitFor(() => expect(screen.queryByText('Tom Becker')).toBeNull())
    expect(calls.filter((c) => c.key === 'POST /api/contacts')).toEqual([{ key: 'POST /api/contacts', body: { email: 'tom@gmail.com' } }])
  })

  test('Refresh reads again, and its failure shows a sentence', async () => {
    const calls = serve({
      'GET /api/accounts': accounts,
      'GET /api/today': today(),
      'POST /api/refresh': () => json({ error: 'Truto is busy. Wait a minute, then press Refresh.', code: 'truto_busy' }, 502),
    })
    open('/')
    await screen.findByText(/Pricing call/)
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('Truto is busy. Wait a minute, then press Refresh.')).toBeTruthy()
    expect(calls.filter((c) => c.key === 'GET /api/today').length).toBeGreaterThanOrEqual(2)
  })
})

describe('People', () => {
  test('a huge list shows 100 at a time, and search finds anyone', async () => {
    const many = Array.from({ length: 5000 }, (_, i) =>
      person({ key: `hubspot-${i}`, contactId: String(i), name: `Person ${String(i).padStart(4, '0')}`, email: `p${i}@example.com`, emails: [], lastTouch: null })
    )
    const body: PeopleResponse = { ...meta({ capped: ['HubSpot contacts'] }), people: many }
    serve({ 'GET /api/accounts': accounts, 'GET /api/people': body })
    open('/people')
    expect(await screen.findByText('5000 people')).toBeTruthy()
    expect(screen.getByText(/read only the first part of them: HubSpot contacts/)).toBeTruthy()
    expect(screen.getAllByText(/^Person \d{4}$/)).toHaveLength(100)
    await userEvent.click(screen.getByRole('button', { name: 'Show 100 more' }))
    expect(screen.getAllByText(/^Person \d{4}$/)).toHaveLength(200)
    await userEvent.type(screen.getByLabelText('Search people'), 'p4321@')
    expect(screen.getByText('1 of 5000 people')).toBeTruthy()
    expect(screen.getByText('Person 4321')).toBeTruthy()
  })

  test('a person opens to their emails and meetings', async () => {
    serve({ 'GET /api/accounts': accounts, 'GET /api/people': { ...meta(), people: [person()] } })
    open('/people')
    await userEvent.click(await screen.findByRole('button', { name: /Ada Brook/ }))
    expect(screen.getByText(/They wrote: Pilot terms/)).toBeTruthy()
    expect(screen.getByText('No meeting in the last 30 days or the next 7.')).toBeTruthy()
  })

  test('HubSpot not read: no one is marked in or out of HubSpot, and nothing offers Add', async () => {
    const problems = [{ app: 'hubspot' as const, label: 'HubSpot', code: 'not_connected', error: 'Connect HubSpot on the Connections page.' }]
    const fromMail = person({ key: 'email-ana@acme.com', contactId: null, name: 'Ana Ruiz', email: 'ana@acme.com', inHubSpot: false })
    serve({ 'GET /api/accounts': accounts, 'GET /api/people': { ...meta({ connected: { hubspot: false, gmail: true, calendar: true }, problems }), people: [fromMail] } })
    open('/people')
    expect(await screen.findByRole('button', { name: /Ana Ruiz/ })).toBeTruthy()
    expect(screen.getByText(/Connect HubSpot on the Connections page/)).toBeTruthy()
    expect(screen.queryByText(/Not in HubSpot/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add to HubSpot' })).toBeNull()
  })

  test('HubSpot read: a person from email is marked Not in HubSpot, with Add', async () => {
    serve({ 'GET /api/accounts': accounts, 'GET /api/people': { ...meta(), people: [suggested] } })
    open('/people')
    expect(await screen.findByText(/Not in HubSpot/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Add to HubSpot' })).toBeTruthy()
  })

  test('no people yet', async () => {
    serve({ 'GET /api/accounts': accounts, 'GET /api/people': { ...meta(), people: [] } })
    open('/people')
    expect(await screen.findByText(/No people yet/)).toBeTruthy()
  })

  test('Add note: the button is off while it saves, and a double click sends one note', async () => {
    let finish: (r: Response) => void = () => {}
    const calls = serve({
      'GET /api/accounts': accounts,
      'GET /api/people': { ...meta(), people: [person()] },
      'POST /api/notes': () => new Promise<Response>((resolve) => (finish = resolve)),
    })
    open('/people')
    await userEvent.click(await screen.findByRole('button', { name: /Ada Brook/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }))
    await userEvent.type(screen.getByLabelText('Note for Ada Brook'), 'Sent the contract')
    const save = screen.getByRole('button', { name: 'Save note to HubSpot' })
    await userEvent.dblClick(save)
    expect((screen.getByRole('button', { name: 'Saving…' }) as HTMLButtonElement).disabled).toBe(true)
    finish(json({ note: { id: 'n1' } }))
    expect(await screen.findByText('Saved to HubSpot.')).toBeTruthy()
    expect(calls.filter((c) => c.key === 'POST /api/notes')).toEqual([{ key: 'POST /api/notes', body: { target: 'contact', id: '1', text: 'Sent the contract' } }])
  })
})

describe('Deals', () => {
  const deals = (over: Partial<DealsResponse> = {}): DealsResponse => ({ ...meta(), deals: [deal()], coldCheck: { ok: true, reason: null }, pipelinesRead: true, ...over })

  test('a deal shows its stage, last touch and whether it is going cold; the stage changes on a pick', async () => {
    const calls = serve({
      'GET /api/accounts': accounts,
      'GET /api/deals': deals(),
      'PATCH /api/deals/d1/stage': { deal: deal({ stage: 'contractsent' }) },
    })
    open('/deals')
    expect(await screen.findByText('Going cold')).toBeTruthy()
    expect(screen.getByText(/17 days ago/)).toBeTruthy()
    await userEvent.selectOptions(screen.getByLabelText('Stage of Northwind pilot'), 'contractsent')
    await waitFor(() => expect(calls.some((c) => c.key === 'PATCH /api/deals/d1/stage')).toBe(true))
    expect(calls.find((c) => c.key === 'PATCH /api/deals/d1/stage')!.body).toEqual({ stage: 'contractsent' })
  })

  test('the stage select is hidden when the stages could not be read', async () => {
    serve({ 'GET /api/accounts': accounts, 'GET /api/deals': deals({ pipelinesRead: false, deals: [deal({ stages: null })] }) })
    open('/deals')
    expect(await screen.findByText(/couldn't read HubSpot's deal stages/)).toBeTruthy()
    expect(screen.queryByLabelText('Stage of Northwind pilot')).toBeNull()
    expect(screen.getByText('Qualified to buy')).toBeTruthy()
  })

  test('a refused stage change shows the server\'s sentence', async () => {
    serve({
      'GET /api/accounts': accounts,
      'GET /api/deals': deals(),
      'PATCH /api/deals/d1/stage': () => json({ error: 'Couldn\'t save to HubSpot. HubSpot needs more permissions.', code: 'missing_scope' }, 502),
    })
    open('/deals')
    await userEvent.selectOptions(await screen.findByLabelText('Stage of Northwind pilot'), 'contractsent')
    expect(await screen.findByText(/HubSpot needs more permissions/)).toBeTruthy()
  })

  test('HubSpot not connected: the banner says so, once', async () => {
    const problems = [{ app: 'hubspot' as const, label: 'HubSpot', code: 'not_connected', error: 'Connect HubSpot on the Connections page.' }]
    serve({ 'GET /api/accounts': accounts, 'GET /api/deals': deals({ ...meta({ connected: { hubspot: false, gmail: true, calendar: true }, problems }), deals: [] }) })
    open('/deals')
    expect(await screen.findByRole('link', { name: 'Go to Connections' })).toBeTruthy()
    expect(screen.getAllByText(/Connect HubSpot/)).toHaveLength(1)
    expect(screen.queryByText('No deals in HubSpot yet.')).toBeNull()
  })
})

describe('Connections', () => {
  test('shows each app\'s state with Connect, Reconnect and Disconnect', async () => {
    serve({ 'GET /api/accounts': accounts })
    open('/connections')
    expect(await screen.findByText(/Contacts, companies and deals · Connected/)).toBeTruthy()
    expect(screen.getByText(/Recent email · Needs reconnecting/)).toBeTruthy()
    expect(screen.getByText(/Meetings · Not connected/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reconnect' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Disconnect' })).toHaveLength(2)
  })

  test('in the demo, Connect puts the sample account back without Truto Link', async () => {
    const calls = serve({ 'GET /api/accounts': { ...accounts, demo: true }, 'POST /api/demo/connect': { connected: 'googlecalendar' }, 'POST /api/refresh': meta() })
    open('/connections')
    expect(await screen.findByText('Demo: sample data')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/demo/connect')).toBe(true))
    expect(calls.find((c) => c.key === 'POST /api/demo/connect')!.body).toEqual({ integration: 'googlecalendar' })
    expect(calls.some((c) => c.key === 'POST /api/link-token')).toBe(false)
  })

  test('Disconnect asks first, then deletes the account', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const calls = serve({ 'GET /api/accounts': accounts, 'DELETE /api/accounts/acct-hubspot': { disconnected: 'acct-hubspot' } })
    open('/connections')
    await userEvent.click((await screen.findAllByRole('button', { name: 'Disconnect' }))[0])
    await waitFor(() => expect(calls.some((c) => c.key === 'DELETE /api/accounts/acct-hubspot')).toBe(true))
    expect(window.confirm).toHaveBeenCalledWith('Disconnect HubSpot? The app forgets what it read from it.')
  })
})
