// The screens against stand-in answers from the teammate's server: the
// chat with a write waiting for a confirm, connections in every state, the
// activity log, and errors shown as one sentence.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, test, vi } from 'vitest'
import { App } from '@/App'
import type { AccountsResponse, Action, ActivityResponse, AppStatus, ChatResponse, SlackStatus, ThreadsResponse } from '@/lib/types'

const slack = (over: Partial<SlackStatus> = {}): SlackStatus => ({
  mode: 'internal',
  state: 'listening',
  sentence: 'Listening in #launch, #eng · about 2,880 Truto calls a day',
  problem: null,
  callsPerDay: 2880,
  channels: [
    { name: 'launch', problem: null },
    { name: 'eng', problem: null },
  ],
  ...over,
})

const app = (key: AppStatus['key'], label: string, account: AppStatus['account']): AppStatus => ({
  key,
  integration: key === 'drive' ? 'googledrive' : key,
  label,
  description: `${label} description`,
  account,
})

const accounts = (over: Partial<AccountsResponse> = {}): AccountsResponse => ({
  demo: true,
  brain: 'canned',
  tracker: 'Jira · ATLAS · Bug',
  slack: slack(),
  apps: [
    app('slack', 'Slack', { id: 'ia_slack', status: 'connected' }),
    app('jira', 'Jira', { id: 'ia_jira', status: 'connected' }),
    app('linear', 'Linear', null),
    app('drive', 'Google Drive', { id: 'ia_drive', status: 'reconnect' }),
  ],
  ...over,
})

const threads: ThreadsResponse = {
  slack: slack(),
  threads: [{ channel: 'C01LAUNCH', channelName: 'launch', ts: '1765900000.000100', text: 'Checkout fails on Safari', user: 'Lena Park', replyCount: 4, replies: '4 replies' }],
}

const action = (over: Partial<Action> = {}): Action => ({
  id: 'act_1',
  kind: 'create_issue',
  status: 'pending',
  input: { title: 'Checkout fails on Safari', description: 'From #launch: the pay button does nothing.' },
  target: { app: 'Jira', label: 'Jira · ATLAS · Bug' },
  where: 'Chat',
  createdAt: '2026-12-17T09:00:00.000Z',
  doneAt: null,
  result: null,
  error: null,
  ...over,
})

type Handler = (init: RequestInit | undefined) => Response | Promise<Response>
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

// A stand-in for the teammate's own server, by "METHOD /path".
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
    </QueryClientProvider>
  )
}

describe('Chat', () => {
  test('starts empty, with the examples and the demo badge', async () => {
    serve({ 'GET /api/accounts': accounts(), 'GET /api/threads': threads })
    open('/')
    expect(screen.getByText('Ask the teammate something, or pick an example.')).toBeTruthy()
    for (const e of ["What's blocking the launch?", 'File a bug from this thread', 'Find the pricing doc', 'Summarise this thread']) {
      expect(screen.getByRole('button', { name: e })).toBeTruthy()
    }
    expect(await screen.findByText('Demo: sample data')).toBeTruthy()
    expect(await screen.findByRole('option', { name: /#launch · Lena Park: Checkout fails on Safari \(4 replies\)/ })).toBeTruthy()
  })

  test('an example question shows the answer and what the teammate read', async () => {
    const answer: ChatResponse = { conversation_id: 'c1', text: '4 open issues are marked as blockers in Jira:', reads: [{ app: 'Jira', what: '4 issues' }], actions: [], brain: 'canned' }
    const calls = serve({ 'GET /api/accounts': accounts(), 'GET /api/threads': threads, 'POST /api/chat': answer })
    open('/')
    await userEvent.click(screen.getByRole('button', { name: "What's blocking the launch?" }))
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('4 open issues are marked as blockers in Jira:')).toBeTruthy()
    expect(screen.getByText('Read: Jira · 4 issues')).toBeTruthy()
    expect(calls.find((c) => c.key === 'POST /api/chat')?.body).toEqual({ text: "What's blocking the launch?", thread: null, conversation_id: null })
  })

  test('filing a bug waits for Confirm, sends the thread, then shows the issue', async () => {
    const calls = serve({
      'GET /api/accounts': accounts(),
      'GET /api/threads': threads,
      'POST /api/chat': { conversation_id: 'c1', text: 'Here is the bug. Confirm to file it.', reads: [], actions: [action()], brain: 'canned' },
      'POST /api/actions/act_1/confirm': { action: action({ status: 'done', result: { key: 'ATLAS-51', url: 'https://example.atlassian.net/browse/ATLAS-51' } }) },
    })
    open('/')
    await screen.findByRole('option', { name: /Checkout fails/ })
    await userEvent.selectOptions(screen.getByLabelText('Thread'), 'C01LAUNCH|1765900000.000100')
    await userEvent.type(screen.getByPlaceholderText('Message @teammate'), 'File a bug from this thread')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    const card = await screen.findByRole('region', { name: 'Issue to file' })
    expect(within(card).getByText('Issue to file')).toBeTruthy()
    expect(within(card).getByText('Jira · ATLAS · Bug')).toBeTruthy()
    expect(within(card).getByText('Checkout fails on Safari')).toBeTruthy()
    expect(calls.some((c) => c.key.endsWith('/confirm'))).toBe(false)
    expect(calls.find((c) => c.key === 'POST /api/chat')?.body).toMatchObject({ thread: { channel: 'C01LAUNCH', ts: '1765900000.000100' } })

    await userEvent.click(within(card).getByRole('button', { name: 'Confirm' }))
    expect(await within(card).findByRole('link', { name: 'ATLAS-51' })).toBeTruthy()
    expect(within(card).queryByRole('button', { name: 'Confirm' })).toBeNull()
    expect(calls.filter((c) => c.key === 'POST /api/actions/act_1/confirm')).toHaveLength(1)
  })

  test('Cancel files nothing', async () => {
    const calls = serve({
      'GET /api/accounts': accounts(),
      'GET /api/threads': threads,
      'POST /api/chat': { conversation_id: 'c1', text: 'Confirm to file it.', reads: [], actions: [action()], brain: 'canned' },
      'POST /api/actions/act_1/cancel': { action: action({ status: 'cancelled' }) },
    })
    open('/')
    await userEvent.type(screen.getByPlaceholderText('Message @teammate'), 'File a bug')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    const card = await screen.findByRole('region', { name: 'Issue to file' })
    await userEvent.click(within(card).getByRole('button', { name: 'Cancel' }))
    expect(await within(card).findByText('Cancelled')).toBeTruthy()
    expect(calls.some((c) => c.key.endsWith('/confirm'))).toBe(false)
  })

  test("a failed answer shows the server's one sentence, and the next question still works", async () => {
    let first = true
    serve({
      'GET /api/accounts': accounts(),
      'GET /api/threads': threads,
      'POST /api/chat': () => {
        if (!first) return json({ conversation_id: 'c2', text: 'Here it is.', reads: [], actions: [], brain: 'claude' })
        first = false
        return json({ error: "Claude isn't answering right now. Try again in a minute.", code: 'ai_unavailable', details: 'overloaded_error' }, 503)
      },
    })
    open('/')
    await userEvent.type(screen.getByPlaceholderText('Message @teammate'), 'Find the pricing doc')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText("Claude isn't answering right now. Try again in a minute.")).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Show details' }))
    expect(screen.getByText('overloaded_error')).toBeTruthy()
    await userEvent.type(screen.getByPlaceholderText('Message @teammate'), 'Find the pricing doc')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('Here it is.')).toBeTruthy()
  })

  test('"the Connections page" in an answer is a link there', async () => {
    const answer: ChatResponse = { conversation_id: 'c1', text: 'Connect Google Drive on the Connections page first.', reads: [], actions: [], brain: 'canned' }
    serve({ 'GET /api/accounts': accounts(), 'GET /api/threads': threads, 'POST /api/chat': answer })
    open('/')
    await userEvent.type(screen.getByPlaceholderText('Message @teammate'), 'Find the pricing doc')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    const link = await screen.findByRole('link', { name: 'Connections page' })
    expect(link.getAttribute('href')).toBe('/connections')
    expect(link.closest('p')?.textContent).toBe('Connect Google Drive on the Connections page first.')
  })

  test("when the server is down, it says so in one sentence", async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'))
    open('/')
    expect(await screen.findByText(/The teammate's server isn't answering/)).toBeTruthy()
  })
})

describe('Connections', () => {
  test('shows each app with its status, the Slack line and where bugs go', async () => {
    serve({ 'GET /api/accounts': accounts() })
    open('/connections')
    expect(await screen.findByText('Listening in #launch, #eng · about 2,880 Truto calls a day')).toBeTruthy()
    expect(screen.getByText(/Jira description · Connected/)).toBeTruthy()
    expect(screen.getByText(/Linear description · Not connected/)).toBeTruthy()
    expect(screen.getByText(/Google Drive description · Reconnect needed/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reconnect' })).toBeTruthy()
    expect(screen.getByText(/Bugs are filed in Jira · ATLAS · Bug\./)).toBeTruthy()
    expect(screen.getByText(/answers only the four examples/)).toBeTruthy()
  })

  test('nothing connected: says how to file issues', async () => {
    serve({
      'GET /api/accounts': accounts({
        tracker: null,
        slack: slack({ state: 'off', sentence: 'Connect Slack so the teammate can listen.', channels: [] }),
        apps: [app('slack', 'Slack', null), app('jira', 'Jira', null), app('linear', 'Linear', null), app('drive', 'Google Drive', null)],
      }),
    })
    open('/connections')
    expect(await screen.findByText(/Connect Jira or Linear to read and file issues\./)).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Connect' })).toHaveLength(4)
    expect(screen.queryByText('Connect Slack so the teammate can listen.')).toBeNull()
  })

  test('Disconnect asks first; Keep it changes nothing', async () => {
    const calls = serve({ 'GET /api/accounts': accounts(), 'DELETE /api/accounts/ia_jira': { disconnected: 'ia_jira' } })
    open('/connections')
    const disconnects = await screen.findAllByRole('button', { name: 'Disconnect' })
    await userEvent.click(disconnects[1])
    const dialog = screen.getByRole('dialog', { name: 'Disconnect Jira' })
    expect(within(dialog).getByText('Disconnect Jira? The teammate stops reading and writing it.')).toBeTruthy()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(calls.some((c) => c.key.startsWith('DELETE'))).toBe(false)

    await userEvent.click(screen.getAllByRole('button', { name: 'Disconnect' })[1])
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Disconnect Jira' })).getByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(calls.filter((c) => c.key === 'DELETE /api/accounts/ia_jira')).toHaveLength(1))
  })

  test('Disconnect says how many waiting writes it cancels', async () => {
    serve({ 'GET /api/accounts': accounts(), 'GET /api/activity': { pending: [action(), action({ id: 'act_3' })], activity: [] } })
    open('/connections')
    await screen.findByRole('link', { name: 'Activity (2 waiting)' })
    await userEvent.click((await screen.findAllByRole('button', { name: 'Disconnect' }))[1])
    const dialog = screen.getByRole('dialog', { name: 'Disconnect Jira' })
    expect(dialog.querySelector('p')?.textContent).toBe(
      'Disconnect Jira? The teammate stops reading and writing it. 2 writes wait for a confirm there; disconnecting cancels them.'
    )
  })

  test('in the demo, Connect uses sample data', async () => {
    const calls = serve({ 'GET /api/accounts': accounts(), 'POST /api/demo/connect': { connected: 'linear' } })
    open('/connections')
    await userEvent.click(await screen.findByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /api/demo/connect')?.body).toEqual({ integration: 'linear' }))
    expect(calls.some((c) => c.key === 'POST /api/link-token')).toBe(false)
  })

  test('stopped listening: the reason, and Start listening again', async () => {
    const stopped = slack({ state: 'stopped', sentence: 'Stopped listening: Truto refused the API token.', problem: 'Check TRUTO_API_TOKEN, then start again.' })
    const calls = serve({ 'GET /api/accounts': accounts({ slack: stopped }), 'POST /api/listener/resume': { slack: slack() } })
    open('/connections')
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Stopped listening: Truto refused the API token.')
    expect(screen.getByText('Check TRUTO_API_TOKEN, then start again.')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Start listening again' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/listener/resume')).toBe(true))
  })

  test('a channel the teammate cannot read says so', async () => {
    const one = slack({ channels: [{ name: 'launch', problem: null }, { name: 'secret', problem: "#secret: the teammate isn't in this channel. Invite it, then wait a minute." }] })
    serve({ 'GET /api/accounts': accounts({ slack: one }) })
    open('/connections')
    expect(await screen.findByText("#secret: the teammate isn't in this channel. Invite it, then wait a minute.")).toBeTruthy()
  })

  test('a refused token shows one sentence and Try again', async () => {
    serve({ 'GET /api/accounts': () => json({ error: 'Truto refused the API token. Check TRUTO_API_TOKEN in .env.', code: 'truto_unauthorized' }, 502) })
    open('/connections')
    expect(await screen.findByText('Truto refused the API token. Check TRUTO_API_TOKEN in .env.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })
})

describe('Activity', () => {
  test('empty: nothing waiting and nothing yet', async () => {
    serve({ 'GET /api/accounts': accounts(), 'GET /api/activity': { pending: [], activity: [] } })
    open('/activity')
    expect(await screen.findByText('Nothing is waiting.')).toBeTruthy()
    expect(screen.getByText('Nothing yet.')).toBeTruthy()
  })

  test('a Slack reply waiting, and the log of reads and writes', async () => {
    const reply = action({
      id: 'act_2',
      kind: 'post_message',
      input: { text: 'Filed ATLAS-51.' },
      target: { app: 'Slack', label: '#launch', channel: 'C01LAUNCH', inReplyTo: { who: 'Priya', text: "@teammate what's blocking the launch?" } },
      where: '#launch',
    })
    const body: ActivityResponse = {
      pending: [reply],
      activity: [
        { id: 'e1', at: '2026-12-17T09:00:00.000Z', where: '#launch', app: 'Jira', what: 'Searched 4 issues', result: 'read' },
        { id: 'e2', at: '2026-12-17T09:01:00.000Z', where: 'Chat', app: 'Jira', what: 'File “Checkout fails”', result: 'failed', detail: 'Jira refused the issue type.' },
      ],
    }
    serve({ 'GET /api/accounts': accounts(), 'GET /api/activity': body })
    open('/activity#act_2')
    const card = await screen.findByRole('region', { name: 'Slack reply to post' })
    expect(within(card).getByText('#launch')).toBeTruthy()
    expect(within(card).getByText('Filed ATLAS-51.')).toBeTruthy()
    expect(within(card).getByText('In reply to')).toBeTruthy()
    expect(within(card).getByText("Priya: @teammate what's blocking the launch?")).toBeTruthy()
    expect(card.id).toBe('act_2')
    expect(screen.getByRole('link', { name: 'Activity (1 waiting)' })).toBeTruthy()
    expect(document.title).toBe('Slack teammate (1 waiting)')
    // On a phone the log scrolls inside its own box, never the whole page.
    expect(screen.getByRole('table').parentElement?.className).toContain('overflow-x-auto')
    const rows = screen.getAllByRole('row')
    expect(rows).toHaveLength(3)
    expect(within(rows[1]).getByText('Searched 4 issues')).toBeTruthy()
    expect(within(rows[1]).getByText('Read')).toBeTruthy()
    expect(within(rows[2]).getByText('Failed')).toBeTruthy()
    expect(within(rows[2]).getByText('Jira refused the issue type.')).toBeTruthy()
  })
})
