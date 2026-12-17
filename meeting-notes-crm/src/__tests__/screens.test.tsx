// The screens against stand-in answers from the app's server: sample data,
// nothing connected, no deal, errors, and the checklist that writes only
// what is ticked.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, test, vi } from 'vitest'
import { App } from '@/App'
import type { AccountsResponse, Change, MeetingView, MeetingsResponse } from '@/lib/types'

const accounts: AccountsResponse = {
  demo: true,
  aiReady: true,
  apps: [
    { key: 'calendar', integration: 'googlecalendar', label: 'Google Calendar', description: 'Which meetings happened', account: { id: 'ia-cal', status: 'connected' } },
    { key: 'hubspot', integration: 'hubspot', label: 'HubSpot', description: 'Deals and contacts', account: { id: 'ia-hs', status: 'reconnect' } },
    { key: 'salesforce', integration: 'salesforce', label: 'Salesforce', description: 'Opportunities and contacts', account: null },
  ],
}

const meta = { problems: [], connected: { calendar: true, crm: 'HubSpot' }, capped: false }

const meetings: MeetingsResponse = {
  ...meta,
  meetings: [
    { id: 'ev-acme', title: 'Acme Logistics pricing call', start: '2026-12-15T15:00:00.000Z', people: ['Dana Reyes'], deal: { id: '301', name: 'Acme Logistics: 50 seats' }, status: 'Summary ready' },
    { id: 'ev-juniper', title: 'Coffee with Juniper', start: '2026-12-12T10:00:00.000Z', people: ['lee@juniper.example'], deal: null, status: 'No transcript' },
  ],
}

const change = (over: Partial<Change>): Change => ({ id: 'amount', field: 'amount', label: 'Amount', before: '24000', after: 30000, why: 'We can do $30,000', applied: false, ...over })

const view = (over: Partial<MeetingView> = {}): MeetingView => ({
  ...meta,
  aiReady: true,
  meeting: { id: 'ev-acme', title: 'Acme Logistics pricing call', start: '2026-12-15T15:00:00.000Z', end: null, attendees: [{ email: 'dana@acme.example', name: 'Dana Reyes', self: false }] },
  crm: { label: 'HubSpot', contactsOnDeal: true },
  deal: { id: '301', name: 'Acme Logistics: 50 seats', stage: 'presentationscheduled', stageLabel: 'Presentation Scheduled', amount: '24000', closeDate: '2027-01-31T17:00:00.000Z', nextStep: 'Send the pricing sheet', accountName: 'Acme' },
  matchedBy: 'contact',
  noDeal: null,
  otherDeals: [],
  deals: [{ id: '301', name: 'Acme Logistics: 50 seats' }],
  transcript: { text: 'Dana: We can do $30,000.', source: 'demo', name: 'Acme', savedAt: '2026-12-16T09:00:00.000Z' },
  proposal: {
    id: 'p1',
    createdAt: '2026-12-16T09:00:00.000Z',
    summary: 'Budget approved.',
    nextSteps: ['Send the order form'],
    risks: [],
    hasDeal: true,
    changes: [
      change({}),
      change({ id: 'closeDate', field: 'closeDate', label: 'Close date', before: '2027-01-31T17:00:00.000Z', after: '2027-01-15', why: 'sign by January 15' }),
      change({ id: 'contact:priya@acme.example', field: 'contact', label: 'New contact', before: null, after: { email: 'priya@acme.example', firstName: 'Priya', lastName: 'Shah' }, afterText: 'Priya Shah <priya@acme.example>', why: 'Her email is' }),
    ],
    dropped: [{ label: 'Stage', reason: 'Quote not found in the transcript' }],
  },
  ...over,
})

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
type Handler = (init: RequestInit | undefined) => Response | Promise<Response>

// A stand-in for the app's own server, by "METHOD /path".
function serve(routes: Record<string, Handler>) {
  const calls: { key: string; body: unknown }[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://127.0.0.1')
    const key = `${init?.method || 'GET'} ${url.pathname}`
    calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    const handler = routes[key]
    if (!handler) return json({ error: 'Not found' }, 404)
    return handler(init)
  })
  return calls
}

const base = { 'GET /api/accounts': () => json(accounts), 'GET /api/demo/transcripts': () => json({ transcripts: [] }) }

function show(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>
  )
}

describe('Meetings', () => {
  test('each meeting with its deal and status, and the demo line', async () => {
    serve({ ...base, 'GET /api/meetings': () => json(meetings) })
    show('/')
    expect(await screen.findByText('Acme Logistics pricing call')).toBeTruthy()
    expect(screen.getByText('HubSpot: Acme Logistics: 50 seats')).toBeTruthy()
    expect(screen.getByText('No deal found')).toBeTruthy()
    expect(screen.getByText('Summary ready')).toBeTruthy()
    expect(screen.getByText('Demo: sample data, nothing is written to a real app.')).toBeTruthy()
  })
  test('nothing connected: one sentence and a way to Connections', async () => {
    const problems = [
      { app: 'calendar', label: 'Google Calendar', code: 'not_connected', error: 'Connect Google Calendar and a CRM to see your meetings.' },
      { app: 'crm', label: 'CRM', code: 'not_connected', error: 'Connect HubSpot or Salesforce to match meetings to deals.' },
    ]
    serve({ ...base, 'GET /api/meetings': () => json({ problems, connected: { calendar: false, crm: null }, capped: false, meetings: [] }) })
    show('/')
    expect(await screen.findByText('Connect Google Calendar and a CRM to see your meetings.')).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Go to Connections' })).toHaveLength(2)
  })
  test('a Truto error: the sentence, with the details behind a button', async () => {
    serve({ ...base, 'GET /api/meetings': () => json({ error: "Truto isn't answering right now. Your data is safe. Try again in a minute.", code: 'truto_down', details: 'Truto answered 503' }, 502) })
    show('/')
    expect(await screen.findByText("Truto isn't answering right now. Your data is safe. Try again in a minute.")).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Show details' }))
    expect(screen.getByText('Truto answered 503')).toBeTruthy()
  })
})

describe('Meeting', () => {
  test('Apply selected sends only the ticked changes, and shows each result', async () => {
    const after = view()
    after.proposal!.changes[0].applied = true
    const calls = serve({
      ...base,
      'GET /api/meetings/ev-acme': () => json(view()),
      'POST /api/meetings/ev-acme/apply': () =>
        json({ results: [{ id: 'amount', ok: true }, { id: 'contact:priya@acme.example', ok: false, error: 'A contact with this email is already in HubSpot.' }], view: after }),
    })
    show('/meetings/ev-acme')
    const button = await screen.findByRole('button', { name: 'Apply selected' })
    expect((button as HTMLButtonElement).disabled).toBe(true)
    // In the deal, and in the "Now" column.
    expect(screen.getAllByText('24,000')).toHaveLength(2)
    expect(screen.getAllByText('2027-01-31')).toHaveLength(2)
    expect(screen.getByText('30,000')).toBeTruthy()
    expect(screen.getByText('Stage: Quote not found in the transcript')).toBeTruthy()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Apply Amount' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Apply New contact' }))
    await userEvent.click(button)
    expect(calls.find((c) => c.key === 'POST /api/meetings/ev-acme/apply')!.body).toEqual({ changeIds: ['amount', 'contact:priya@acme.example'] })
    expect(await screen.findByText('A contact with this email is already in HubSpot.')).toBeTruthy()
    expect(screen.getByText('Applied')).toBeTruthy()
    expect((screen.getByRole('checkbox', { name: 'Apply Close date' }) as HTMLInputElement).checked).toBe(false)
  })
  test('no deal: the sentence, a deal to pick, and nothing to apply', async () => {
    serve({
      ...base,
      'GET /api/meetings/ev-juniper': () =>
        json(view({ deal: null, noDeal: 'No deal found for this meeting.', proposal: { ...view().proposal!, hasDeal: false, changes: [], dropped: [] } })),
    })
    show('/meetings/ev-juniper')
    expect(await screen.findByText('No deal found for this meeting.')).toBeTruthy()
    expect(screen.getByText('Pick a deal to propose CRM changes.')).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Deal' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Apply selected' })).toBeNull()
  })
  test("Claude's error is one sentence", async () => {
    serve({
      ...base,
      'GET /api/meetings/ev-acme': () => json(view({ proposal: null })),
      'POST /api/meetings/ev-acme/summary': () => json({ error: 'Claude is busy. Try again in a minute.', code: 'busy' }, 502),
    })
    show('/meetings/ev-acme')
    await userEvent.click(await screen.findByRole('button', { name: 'Write summary' }))
    expect(await screen.findByText('Claude is busy. Try again in a minute.')).toBeTruthy()
  })
  test('no transcript: Write summary waits for one', async () => {
    serve({ ...base, 'GET /api/meetings/ev-acme': () => json(view({ transcript: null, proposal: null })) })
    show('/meetings/ev-acme')
    expect(((await screen.findByRole('button', { name: 'Write summary' })) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Add a transcript first.')).toBeTruthy()
  })
  test('a transcript too long: the sentence from the server', async () => {
    serve({
      ...base,
      'GET /api/meetings/ev-acme': () => json(view({ transcript: null, proposal: null })),
      'PUT /api/meetings/ev-acme/transcript': () => json({ error: 'This transcript is too long: 250,000 characters. The limit is 200,000.', code: 'transcript_too_long' }, 400),
    })
    show('/meetings/ev-acme')
    await userEvent.click(await screen.findByLabelText('Transcript'))
    await userEvent.paste('word '.repeat(10))
    await userEvent.click(screen.getByRole('button', { name: 'Save transcript' }))
    expect(await screen.findByText('This transcript is too long: 250,000 characters. The limit is 200,000.')).toBeTruthy()
  })
})

describe('Connections', () => {
  test('each app with its state, and Disconnect asks first', async () => {
    const calls = serve({ ...base, 'DELETE /api/accounts/ia-cal': () => json({ disconnected: 'ia-cal' }) })
    show('/connections')
    expect(await screen.findByText('Opportunities and contacts · Not connected')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reconnect' })).toBeTruthy()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    const [first] = screen.getAllByRole('button', { name: 'Disconnect' })
    await userEvent.click(first)
    expect(calls.some((c) => c.key.startsWith('DELETE'))).toBe(false)
    await userEvent.click(first)
    await waitFor(() => expect(calls.some((c) => c.key === 'DELETE /api/accounts/ia-cal')).toBe(true))
    expect(confirm).toHaveBeenCalledTimes(2)
  })
})
