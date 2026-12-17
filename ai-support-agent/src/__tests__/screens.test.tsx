// The screens against stand-in answers from the app's server: sample tickets,
// nothing connected, one help desk only, an empty help center, errors, posting
// and huge lists.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, test, vi } from 'vitest'
import { App } from '@/App'
import type { AccountsResponse, Draft, InboxResponse, Meta, TicketResponse, TicketRow } from '@/lib/types'

const authenticate = vi.fn()
vi.mock('@truto/truto-link-sdk', () => ({ default: (...args: unknown[]) => authenticate(...args) }))

const meta = (over: Partial<Meta> = {}): Meta => ({
  refreshedAt: '2026-12-17T09:00:00.000Z',
  problems: [],
  capped: [],
  connected: { zendesk: true, intercom: true },
  articles: { zendesk: { count: 24, problem: null }, intercom: { count: 16, problem: null } },
  drafting: 0,
  ...over,
})

const row = (over: Partial<TicketRow> = {}): TicketRow => ({
  key: 'zendesk:1309',
  app: 'zendesk',
  appLabel: 'Zendesk',
  id: '1309',
  subject: 'I want to cancel and stop being charged',
  customer: { name: 'Diego Brennan', email: 'diego@example.com' },
  preview: 'Please cancel my plan.',
  status: 'open',
  updatedAt: '2026-12-16T08:00:00.000Z',
  state: 'ready',
  confidence: 'high',
  reasons: [],
  ...over,
})

const inbox = (over: Partial<InboxResponse> = {}): InboxResponse => ({
  ...meta(),
  tickets: [
    row(),
    row({ key: 'intercom:979', app: 'intercom', appLabel: 'Intercom', id: '979', subject: 'Export to CSV is broken', customer: { name: 'Mia Ford', email: null }, state: 'needs_human', confidence: 'low', reasons: ['The customer sounds angry.'] }),
  ],
  ...over,
})

const draft = (over: Partial<Draft> = {}): Draft => ({
  state: 'ready',
  reply: 'You can cancel under Settings, then Billing.',
  sources: [{ id: 'a1', title: 'Cancel your plan', url: 'https://help.example.com/a1' }],
  confidence: 'high',
  tone: 'calm',
  reason: 'The article on cancelling answers this.',
  needsHuman: false,
  reasons: [],
  code: null,
  error: null,
  details: null,
  ...over,
})

const ticket = (over: Partial<TicketResponse> = {}): TicketResponse => ({
  ...row(),
  messages: [
    { id: 'm1', author: { name: 'Diego Brennan', role: 'customer' }, internal: false, at: '2026-12-16T07:00:00.000Z', text: 'Please cancel my plan.' },
    { id: 'm2', author: { name: 'Sam Agent', role: 'agent' }, internal: true, at: '2026-12-16T07:30:00.000Z', text: 'Checked their account: nothing odd.' },
  ],
  draft: draft(),
  post: null,
  handed: null,
  articlesProblem: null,
  demo: false,
  ...over,
})

const accounts = (over: Partial<AccountsResponse> = {}): AccountsResponse => ({
  demo: false,
  apps: [
    { key: 'zendesk', integration: 'zendesk', label: 'Zendesk', description: 'Tickets and Help Center articles', account: { id: 'acct-zendesk', status: 'connected' } },
    { key: 'intercom', integration: 'intercom', label: 'Intercom', description: 'Conversations and Help Center articles', account: null },
  ],
  ...over,
})

type Handler = (body: unknown) => Response | Promise<Response>
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

// A stand-in for the app's own server, by "METHOD /path".
function serve(routes: Record<string, Handler | unknown>) {
  const calls: { key: string; body: unknown }[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const key = `${init?.method || 'GET'} ${new URL(url, 'http://127.0.0.1').pathname}`
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ key, body })
    const route = routes[key]
    if (route === undefined) return json({ error: 'Not found' }, 404)
    return typeof route === 'function' ? (route as Handler)(body) : json(route)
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

const TICKET = 'GET /api/tickets/zendesk/1309'
const POST = 'POST /api/tickets/zendesk/1309/post'

describe('Inbox', () => {
  test('shows open tickets newest first, and each state', async () => {
    serve({ 'GET /api/accounts': accounts(), 'GET /api/inbox': inbox() })
    open('/')
    expect(await screen.findByText('I want to cancel and stop being charged')).toBeTruthy()
    const items = screen.getAllByRole('listitem')
    expect(within(items[0]).getByText(/Draft ready · high confidence/)).toBeTruthy()
    expect(within(items[1]).getByText('Needs a human')).toBeTruthy()
    expect(within(items[1]).getByText('The customer sounds angry.')).toBeTruthy()
    expect(screen.getByRole('button', { name: '2 open' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '1 with a draft ready' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '1 need a human' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'I want to cancel and stop being charged' }).getAttribute('href')).toBe('/tickets/zendesk/1309')
  })

  test('the counts filter the list', async () => {
    serve({ 'GET /api/accounts': accounts(), 'GET /api/inbox': inbox() })
    open('/')
    await userEvent.click(await screen.findByRole('button', { name: '1 need a human' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByText('Export to CSV is broken')).toBeTruthy()
    expect(screen.getByRole('button', { name: '1 need a human' }).getAttribute('aria-pressed')).toBe('true')
    await userEvent.click(screen.getByRole('button', { name: '1 with a draft ready' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByText('I want to cancel and stop being charged')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: '2 open' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
  })

  test('nothing connected: one sentence and the way to Connections', async () => {
    serve({ 'GET /api/accounts': accounts(), 'GET /api/inbox': inbox({ ...meta({ connected: { zendesk: false, intercom: false }, articles: { zendesk: null, intercom: null } }), tickets: [] }) })
    open('/')
    expect(await screen.findByText('Connect Zendesk or Intercom to see your open tickets here.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Go to Connections' })).toBeTruthy()
  })

  test('one help desk only: works alone and says how to add the other', async () => {
    serve({ 'GET /api/accounts': accounts(), 'GET /api/inbox': inbox({ ...meta({ connected: { zendesk: true, intercom: false }, articles: { zendesk: { count: 24, problem: null }, intercom: null } }), tickets: [row()] }) })
    open('/')
    expect(await screen.findByText('I want to cancel and stop being charged')).toBeTruthy()
    expect(screen.getByText(/Only Zendesk is connected/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Connect Intercom' })).toBeTruthy()
  })

  test('empty help center: says every ticket needs a human, and the tickets stay on screen', async () => {
    const problem = { code: 'no_help_center', error: 'Your help center has no articles yet, so every ticket needs a human.' }
    serve({
      'GET /api/accounts': accounts(),
      'GET /api/inbox': inbox({ ...meta({ articles: { zendesk: { count: 0, problem }, intercom: { count: 16, problem: null } } }), tickets: [row({ state: 'needs_human', confidence: null, reasons: [problem.error] })] }),
    })
    open('/')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('Zendesk: Your help center has no articles yet, so every ticket needs a human.')
    expect(screen.getByText('I want to cancel and stop being charged')).toBeTruthy()
  })

  test('no access to articles: one sentence, and the way to reconnect', async () => {
    const problem = { code: 'articles_access', error: 'The app can\'t read your Intercom help center articles. Reconnect Intercom and allow access to articles; until then every ticket needs a human.' }
    serve({ 'GET /api/accounts': accounts(), 'GET /api/inbox': inbox({ ...meta({ articles: { zendesk: { count: 24, problem: null }, intercom: { count: 0, problem } } }) }) })
    open('/')
    expect(await screen.findByText(/can't read your Intercom help center articles/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Go to Connections' })).toBeTruthy()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
  })

  test.each([
    [401, 'truto_token', 'Truto didn\'t accept the app\'s API token. Check TRUTO_API_TOKEN in the .env file, then restart the app.'],
    [402, 'plan_limit', 'Your Truto plan\'s limit is reached. Check your plan and usage in the Truto dashboard, then try again.'],
    [429, 'app_busy', 'Zendesk is getting too many calls right now. Wait a minute, then try again.'],
    [502, 'truto_down', 'Truto isn\'t answering right now. Your tickets are safe. Try again in a minute.'],
  ])('a Truto %i shows the server\'s sentence', async (status, code, error) => {
    serve({ 'GET /api/accounts': accounts(), 'GET /api/inbox': () => json({ error, code, details: 'raw answer' }, status) })
    open('/')
    expect(await screen.findByText(error)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Show details' }))
    expect(screen.getByText('raw answer')).toBeTruthy()
  })

  test('one help desk failing leaves the other shown', async () => {
    serve({
      'GET /api/accounts': accounts(),
      'GET /api/inbox': inbox({ ...meta({ connected: { zendesk: true, intercom: false }, problems: [{ app: 'intercom', label: 'Intercom', code: 'app_signed_out', error: 'Intercom signed the app out. Reconnect it on the Connections page, then press Refresh.' }] }), tickets: [row()] }),
    })
    open('/')
    expect(await screen.findByText(/Intercom signed the app out/)).toBeTruthy()
    expect(screen.getByText('I want to cancel and stop being charged')).toBeTruthy()
    expect(screen.queryByText(/Only Zendesk is connected/)).toBeNull()
  })

  test('the server not answering', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'))
    open('/')
    expect(await screen.findByText('The app\'s server isn\'t answering. Check that it is still running, then try again.')).toBeTruthy()
  })

  test('huge lists: every ticket shows, and the page says the lists were cut', async () => {
    const tickets = Array.from({ length: 1000 }, (_, i) => row({ key: `zendesk:${i}`, id: String(i), subject: `Ticket number ${i}` }))
    serve({ 'GET /api/accounts': accounts(), 'GET /api/inbox': inbox({ ...meta({ capped: ['Zendesk tickets', 'Intercom tickets'] }), tickets }) })
    open('/')
    expect(await screen.findByText('Ticket number 999')).toBeTruthy()
    expect(screen.getAllByRole('listitem')).toHaveLength(1000)
    expect(screen.getByText('Some lists are long, so the app read only the newest part of them: Zendesk tickets, Intercom tickets.')).toBeTruthy()
  })

  test('while Claude drafts, the inbox asks again until it is done', async () => {
    let n = 0
    serve({
      'GET /api/accounts': accounts(),
      'GET /api/inbox': () => (n++ === 0 ? json(inbox({ drafting: 2, tickets: [row({ state: 'drafting', confidence: null })] })) : json(inbox({ tickets: [row()] }))),
    })
    open('/')
    expect(await screen.findByText('Drafting…')).toBeTruthy()
    expect(screen.getByText(/Claude is writing 2 drafts/)).toBeTruthy()
    expect(await screen.findByText(/Draft ready/, {}, { timeout: 4000 })).toBeTruthy()
  })
})

describe('Ticket', () => {
  test('shows the conversation, the draft, its sources and confidence; internal note is the default', async () => {
    serve({ 'GET /api/accounts': accounts(), [TICKET]: ticket() })
    open('/tickets/zendesk/1309')
    expect(await screen.findByText('Please cancel my plan.')).toBeTruthy()
    expect(screen.getByText(/Internal note ·/)).toBeTruthy()
    expect((screen.getByLabelText('Reply text') as HTMLTextAreaElement).value).toBe('You can cancel under Settings, then Billing.')
    expect(screen.getByRole('link', { name: 'Cancel your plan' }).getAttribute('href')).toBe('https://help.example.com/a1')
    expect(screen.getByText('Confidence: High')).toBeTruthy()
    expect((screen.getByLabelText('Internal note') as HTMLInputElement).checked).toBe(true)
    expect((screen.getByLabelText('Public reply to the customer') as HTMLInputElement).checked).toBe(false)
  })

  test('HTML a customer wrote shows as text and never runs', async () => {
    const evil = '<script>window.hacked = true</script><img src=x onerror="window.hacked = true">'
    serve({
      'GET /api/accounts': accounts(),
      [TICKET]: ticket({
        subject: '<b>bold</b>',
        messages: [{ id: 'm1', author: { name: '<i>Eve</i>', role: 'customer' }, internal: false, at: null, text: evil }],
        draft: draft({ sources: [{ id: 'a1', title: 'Bad link', url: 'javascript:alert(1)' }, { id: 'a2', title: 'Data link', url: 'data:text/html,hi' }] }),
      }),
    })
    const { container } = open('/tickets/zendesk/1309')
    expect(await screen.findByText(evil)).toBeTruthy()
    expect(screen.getByText('<b>bold</b>')).toBeTruthy()
    expect(container.querySelector('script, img, b, i')).toBeNull()
    expect((window as unknown as { hacked?: boolean }).hacked).toBeUndefined()
    expect(screen.getByText('Bad link').closest('a')).toBeNull()
    expect(screen.getByText('Data link').closest('a')).toBeNull()
  })

  test('Approve and post sends the edited reply as an internal note, shows it posted, then can post it publicly', async () => {
    let post: TicketResponse['post'] = null
    const calls = serve({
      'GET /api/accounts': accounts(),
      [TICKET]: () => json(ticket({ post })),
      [POST]: (body) => {
        const b = body as { text: string; public: boolean }
        post = { state: 'posted', isPublic: b.public, at: b.public ? '2026-12-17T09:06:00.000Z' : '2026-12-17T09:05:00.000Z', text: b.text }
        return json({ post })
      },
    })
    open('/tickets/zendesk/1309')
    const box = await screen.findByLabelText('Reply text')
    await userEvent.clear(box)
    await userEvent.type(box, 'Done: your plan is cancelled.')
    await userEvent.click(screen.getByRole('button', { name: 'Approve and post' }))
    expect(await screen.findByText(/Posted as an internal note/)).toBeTruthy()
    expect(screen.getByText('Done: your plan is cancelled.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Approve and post' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Post as public reply' }))
    expect(await screen.findByText(/Posted as a public reply/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Post as public reply' })).toBeNull()
    expect(calls.filter((c) => c.key === POST).map((c) => c.body)).toEqual([
      { text: 'Done: your plan is cancelled.', public: false },
      { text: 'Done: your plan is cancelled.', public: true },
    ])
  })

  test('text the person types while Claude writes the first draft stays when the draft arrives', async () => {
    let ready = false
    serve({
      'GET /api/accounts': accounts(),
      [TICKET]: () => json(ticket({ draft: ready ? draft() : draft({ state: 'drafting', reply: null, sources: [], confidence: null }) })),
    })
    open('/tickets/zendesk/1309')
    await screen.findByText('Claude is writing a draft…')
    await userEvent.type(screen.getByLabelText('Reply text'), 'My own answer to Diego')
    ready = true
    expect(await screen.findByText('Confidence: High', {}, { timeout: 4000 })).toBeTruthy()
    expect((screen.getByLabelText('Reply text') as HTMLTextAreaElement).value).toBe('My own answer to Diego')
  })

  test('the ticket\'s status shows as a label', async () => {
    serve({ 'GET /api/accounts': accounts(), [TICKET]: ticket({ status: 'new' }) })
    open('/tickets/zendesk/1309')
    expect(await screen.findByText(/Zendesk #1309 · New$/)).toBeTruthy()
  })

  test('a public reply only when the person picks it', async () => {
    const calls = serve({ 'GET /api/accounts': accounts(), [TICKET]: ticket(), [POST]: { post: { state: 'posted', isPublic: true, at: '2026-12-17T09:05:00.000Z' } } })
    open('/tickets/zendesk/1309')
    await userEvent.click(await screen.findByLabelText('Public reply to the customer'))
    await userEvent.click(screen.getByRole('button', { name: 'Approve and post' }))
    await waitFor(() => expect(calls.some((c) => c.key === POST)).toBe(true))
    expect(calls.find((c) => c.key === POST)!.body).toEqual({ text: 'You can cancel under Settings, then Billing.', public: true })
  })

  test('nothing is posted without the click', async () => {
    const calls = serve({ 'GET /api/accounts': accounts(), [TICKET]: ticket() })
    open('/tickets/zendesk/1309')
    await screen.findByLabelText('Reply text')
    expect(calls.filter((c) => c.key.startsWith('POST'))).toEqual([])
  })

  test('a reply already posted is refused with one sentence', async () => {
    serve({ 'GET /api/accounts': accounts(), [TICKET]: ticket(), [POST]: () => json({ error: 'This reply is already posted.', code: 'already_posted' }, 409) })
    open('/tickets/zendesk/1309')
    await userEvent.click(await screen.findByRole('button', { name: 'Approve and post' }))
    expect(await screen.findByText('This reply is already posted.')).toBeTruthy()
  })

  test('a post the app couldn\'t confirm: the person checks, then posts again', async () => {
    const sentence = 'Couldn\'t confirm the reply reached Zendesk. Look at the ticket in Zendesk before you post again.'
    let n = 0
    const calls = serve({
      'GET /api/accounts': accounts(),
      [TICKET]: ticket(),
      [POST]: () => (n++ === 0 ? json({ error: sentence, code: 'unconfirmed' }, 502) : json({ post: { state: 'posted', isPublic: false, at: '2026-12-17T09:05:00.000Z' } })),
    })
    open('/tickets/zendesk/1309')
    await userEvent.click(await screen.findByRole('button', { name: 'Approve and post' }))
    expect(await screen.findByText(sentence)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Approve and post' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'I checked: post again' }))
    await waitFor(() => expect(calls.filter((c) => c.key === POST)).toHaveLength(2))
    expect(calls.filter((c) => c.key === POST)[1].body).toEqual({ text: 'You can cancel under Settings, then Billing.', public: false, checked: true })
  })

  test('an unconfirmed post saved on the server shows the same choice after a reload', async () => {
    serve({ 'GET /api/accounts': accounts(), [TICKET]: ticket({ post: { state: 'unconfirmed', isPublic: false, at: '2026-12-17T09:05:00.000Z', text: null } }) })
    open('/tickets/zendesk/1309')
    expect(await screen.findByText(/couldn't confirm the last reply reached Zendesk/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'I checked: post again' })).toBeTruthy()
  })

  test('low confidence or an angry tone: "Needs a human" with the reasons', async () => {
    serve({
      'GET /api/accounts': accounts(),
      [TICKET]: ticket({ draft: draft({ confidence: 'low', tone: 'angry', needsHuman: true, reasons: ['Claude isn\'t sure about this reply.', 'The customer sounds angry.'] }) }),
    })
    open('/tickets/zendesk/1309')
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('Needs a human')).toBeTruthy()
    expect(within(alert).getByText('Claude isn\'t sure about this reply.')).toBeTruthy()
    expect(within(alert).getByText('The customer sounds angry.')).toBeTruthy()
    expect(screen.getByText('Confidence: Low')).toBeTruthy()
  })

  test('an AI error: one sentence, and Try again drafts again', async () => {
    const calls = serve({
      'GET /api/accounts': accounts(),
      [TICKET]: ticket({ draft: draft({ state: 'error', reply: null, sources: [], confidence: null, needsHuman: true, code: 'ai_key', error: 'Claude didn\'t accept the app\'s API key. Check ANTHROPIC_API_KEY in the .env file, then restart the app.', details: '401 invalid x-api-key' }) }),
      'POST /api/tickets/zendesk/1309/draft': { draft: draft({ state: 'drafting' }) },
    })
    open('/tickets/zendesk/1309')
    expect(await screen.findByText('Claude didn\'t accept the app\'s API key. Check ANTHROPIC_API_KEY in the .env file, then restart the app.')).toBeTruthy()
    expect((screen.getByLabelText('Reply text') as HTMLTextAreaElement).value).toBe('')
    expect((screen.getByRole('button', { name: 'Approve and post' }) as HTMLButtonElement).disabled).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/tickets/zendesk/1309/draft')).toBe(true))
  })

  test('while Claude writes, the page says so', async () => {
    serve({ 'GET /api/accounts': accounts(), [TICKET]: ticket({ draft: draft({ state: 'drafting', reply: null, sources: [], confidence: null }) }) })
    open('/tickets/zendesk/1309')
    expect(await screen.findByText('Claude is writing a draft…')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Draft again' }) as HTMLButtonElement).disabled).toBe(true)
  })

  test('Hand to human, and take it back', async () => {
    let handed = false
    const calls = serve({
      'GET /api/accounts': accounts(),
      [TICKET]: () => json(ticket(handed ? { handed: { lastCustomerId: 'm1', at: '2026-12-17T09:05:00.000Z' } } : {})),
      'POST /api/tickets/zendesk/1309/hand': (body) => {
        handed = (body as { handed: boolean }).handed
        return json({ handed: handed ? { lastCustomerId: 'm1', at: '2026-12-17T09:05:00.000Z' } : null })
      },
    })
    open('/tickets/zendesk/1309')
    await userEvent.click(await screen.findByRole('button', { name: 'Hand to human' }))
    expect(await screen.findByText(/Handed to a human on/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Take it back' }))
    await waitFor(() => expect(screen.queryByText(/Handed to a human on/)).toBeNull())
    expect(calls.filter((c) => c.key.endsWith('/hand')).map((c) => c.body)).toEqual([{ handed: true }, { handed: false }])
  })

  test('a ticket that is gone says so', async () => {
    serve({ 'GET /api/accounts': accounts(), [TICKET]: () => json({ error: 'That ticket isn\'t open any more, or the app hasn\'t read it yet. Press Refresh.', code: 'not_found' }, 404) })
    open('/tickets/zendesk/1309')
    expect(await screen.findByText(/That ticket isn't open any more/)).toBeTruthy()
  })
})

describe('Connections', () => {
  test('Disconnect asks first; Cancel keeps the connection', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const calls = serve({ 'GET /api/accounts': accounts(), 'DELETE /api/accounts/acct-zendesk': { disconnected: 'acct-zendesk' } })
    open('/connections')
    await userEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
    expect(confirm).toHaveBeenCalledWith('Disconnect Zendesk? The app forgets what it read from it.')
    expect(calls.some((c) => c.key.startsWith('DELETE'))).toBe(false)
    confirm.mockReturnValue(true)
    await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'DELETE /api/accounts/acct-zendesk')).toBe(true))
  })

  test('Connect opens Truto Link with the link token, which is never kept, shown or logged', async () => {
    const token = 'lt_secret_link_token_123'
    authenticate.mockReset().mockResolvedValue({ result: 'success' })
    const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'info'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error'), vi.spyOn(console, 'debug')]
    const calls = serve({ 'GET /api/accounts': accounts(), 'POST /api/link-token': { link_token: token }, 'POST /api/refresh': meta() })
    const { container } = open('/connections')
    await userEvent.click(await screen.findByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(authenticate).toHaveBeenCalledWith(token, { integration: 'intercom' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/refresh')).toBe(true))
    const stored = [...Object.keys(localStorage).map((k) => k + localStorage.getItem(k)), ...Object.keys(sessionStorage).map((k) => k + sessionStorage.getItem(k))].join(' ')
    expect(stored).not.toContain(token)
    expect(window.location.href).not.toContain(token)
    expect(document.cookie).not.toContain(token)
    expect(container.innerHTML).not.toContain(token)
    for (const spy of logs) expect(JSON.stringify(spy.mock.calls)).not.toContain(token)
  })

  test('closing Truto Link is not an error; a blocked pop-up says what to do', async () => {
    authenticate.mockReset().mockRejectedValueOnce('closed').mockRejectedValueOnce('blocked')
    serve({ 'GET /api/accounts': accounts(), 'POST /api/link-token': { link_token: 'lt' } })
    open('/connections')
    await userEvent.click(await screen.findByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(authenticate).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alert')).toBeNull()
    await userEvent.click(await screen.findByRole('button', { name: 'Connect' }))
    expect(await screen.findByText('The browser blocked Truto Link\'s window. Allow pop-ups for this page, then try again.')).toBeTruthy()
  })

  test('in the demo, Connect puts the sample account back and asks for no link token', async () => {
    authenticate.mockReset()
    const calls = serve({ 'GET /api/accounts': accounts({ demo: true }), 'POST /api/demo/connect': { connected: 'intercom' }, 'POST /api/refresh': meta() })
    open('/connections')
    expect(await screen.findByText('Demo: sample data')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/demo/connect')).toBe(true))
    expect(calls.find((c) => c.key === 'POST /api/demo/connect')!.body).toEqual({ integration: 'intercom' })
    expect(calls.some((c) => c.key === 'POST /api/link-token')).toBe(false)
    expect(authenticate).not.toHaveBeenCalled()
  })

  test('an account that needs reconnecting reconnects that account', async () => {
    authenticate.mockReset().mockResolvedValue({})
    const calls = serve({
      'GET /api/accounts': accounts({ apps: [{ key: 'zendesk', integration: 'zendesk', label: 'Zendesk', description: 'Tickets', account: { id: 'acct-zendesk', status: 'reconnect' } }] }),
      'POST /api/link-token': { link_token: 'lt' },
      'POST /api/refresh': meta(),
    })
    open('/connections')
    expect(await screen.findByText(/Needs reconnecting/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Reconnect' }))
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /api/link-token')?.body).toEqual({ integrated_account_id: 'acct-zendesk' }))
  })
})
