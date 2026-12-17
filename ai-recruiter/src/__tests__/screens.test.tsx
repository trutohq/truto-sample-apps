// The screens against stand-in answers from the app's server: sample data,
// nothing connected, an empty job, errors and huge lists.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, test, vi } from 'vitest'
import { App } from '@/App'
import type { AccountsResponse, ApplicationResponse, FullScore, JobResponse } from '@/lib/types'

type Handler = (init: RequestInit | undefined, url: string) => Response | Promise<Response>
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const fail = (status: number, error: string, code: string, details?: string) => () => json({ error, code, details }, status)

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

const writes = (calls: { key: string }[]) => calls.filter((c) => !c.key.startsWith('GET '))

const accounts: AccountsResponse = {
  demo: false,
  scorer: 'Claude',
  apps: [
    { key: 'ats', integration: 'ashby', label: 'Ashby', description: 'Jobs and applicants', account: { id: 'acct-ashby', status: 'connected' } },
    { key: 'calendar', integration: 'googlecalendar', label: 'Google Calendar', description: 'Interviewers\' free and busy times', account: null },
  ],
}

const fullScore: FullScore = {
  score: 6,
  recommendation: 'maybe',
  met: 2,
  partly: 0,
  notMet: 1,
  noEvidence: 1,
  by: 'Claude',
  at: '2026-12-14T08:00:00.000Z',
  results: [
    { mustHave: '5+ years of Node.js', result: 'met', reason: 'Six years at Lumen on Node.js services.' },
    { mustHave: 'Postgres', result: 'met', reason: 'Ran the Postgres migration.' },
    { mustHave: 'Kubernetes', result: 'not_met', reason: 'Deploys to Heroku only.' },
    { mustHave: 'On-call', result: 'no_evidence', reason: 'The profile does not say.' },
  ],
}

const job = (over: Partial<JobResponse> = {}): JobResponse => ({
  ats: 'Ashby',
  scorer: 'Claude',
  job: { id: 'job-backend', title: 'Backend Engineer' },
  mustHaves: ['5+ years of Node.js', 'Postgres', 'Kubernetes', 'On-call'],
  applicants: [
    { id: 'app-1', name: 'Ada Brook', stage: 'Application review', appliedAt: '2026-12-01T09:00:00.000Z', score: { score: 9, recommendation: 'advance', met: 3, partly: 1, notMet: 0, noEvidence: 0 } },
    { id: 'app-2', name: 'Ben Ortiz', stage: 'Application review', appliedAt: '2026-12-02T09:00:00.000Z', score: { score: 6, recommendation: 'maybe', met: 2, partly: 0, notMet: 1, noEvidence: 1 } },
    { id: 'app-3', name: 'Cleo Park', stage: 'Application review', appliedAt: '2026-12-03T09:00:00.000Z', score: null },
  ],
  more: false,
  ...over,
})

const application = (over: Partial<ApplicationResponse> = {}): ApplicationResponse => ({
  ats: 'Ashby',
  scorer: 'Claude',
  application: { id: 'app-2', status: 'Active', stage: { id: 's1', title: 'Application review', type: 'Active', planId: 'plan-eng' }, appliedAt: '2026-12-02T09:00:00.000Z' },
  job: { id: 'job-backend', title: 'Backend Engineer' },
  candidate: { name: 'Ben Ortiz', emails: ['ben@example.com'], phones: [], position: 'Backend Engineer', company: 'Lumen', location: 'Leeds', tags: ['Referral'] },
  notes: [{ id: 'n1', text: 'Good first call.', at: '2026-12-05T09:00:00.000Z' }],
  stages: [
    { id: 's1', title: 'Application review', type: 'Active' },
    { id: 's2', title: 'Phone screen', type: 'Active' },
  ],
  nextStage: { id: 's2', title: 'Phone screen', type: 'Active' },
  interviewers: [
    { userId: 'u1', email: 'tom.berg@example.com', name: 'Tom Berg', role: 'Hiring Manager' },
    { userId: 'u2', email: 'priya.shah@example.com', name: 'Priya Shah', role: 'Interviewer' },
  ],
  mustHaves: job().mustHaves,
  score: fullScore,
  ...over,
})

describe('Jobs', () => {
  test('lists the open jobs, each a link to its applicants', async () => {
    serve({ 'GET /api/accounts': accounts, 'GET /api/jobs': { ats: 'Ashby', jobs: [{ id: 'job-backend', title: 'Backend Engineer' }] } })
    open('/')
    const link = await screen.findByRole('link', { name: 'Backend Engineer' })
    expect(link.getAttribute('href')).toBe('/jobs/job-backend')
  })

  test('nothing connected: one sentence and a way to Connections', async () => {
    serve({ 'GET /api/accounts': accounts, 'GET /api/jobs': fail(409, 'Connect Ashby on the Connections page to see your jobs.', 'not_connected') })
    open('/')
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('Connect Ashby on the Connections page to see your jobs.')).toBeTruthy()
    expect(within(alert).getByRole('link', { name: 'Go to Connections' })).toBeTruthy()
  })

  test('Truto errors: the plain sentence, with the raw text behind Show details', async () => {
    for (const [status, code, sentence] of [
      [401, 'truto_token', 'Truto didn\'t accept the app\'s API token. Check TRUTO_API_TOKEN in the .env file, then restart the app.'],
      [402, 'plan_limit', 'Your Truto plan\'s limit is reached. Check your plan and usage in the Truto dashboard, then try again.'],
      [429, 'app_busy', 'Ashby is getting too many calls right now. Wait a minute, then try again.'],
      [500, 'app_down', 'Ashby isn\'t answering right now. That\'s on Ashby\'s side, and your data is safe. Try again in a few minutes.'],
    ] as const) {
      serve({ 'GET /api/accounts': accounts, 'GET /api/jobs': fail(502, sentence, code, `Truto answered ${status} to GET /proxy/jobs`) })
      const view = open('/')
      expect(await screen.findByText(sentence)).toBeTruthy()
      expect(screen.queryByText(/Truto answered/)).toBeNull()
      await userEvent.click(screen.getByRole('button', { name: 'Show details' }))
      expect(screen.getByText(`Truto answered ${status} to GET /proxy/jobs`)).toBeTruthy()
      view.unmount()
      vi.restoreAllMocks()
    }
  })

  test('no open jobs', async () => {
    serve({ 'GET /api/accounts': accounts, 'GET /api/jobs': { ats: 'Ashby', jobs: [] } })
    open('/')
    expect(await screen.findByText('No open jobs in Ashby.')).toBeTruthy()
  })

  test('the app\'s server is down', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'))
    open('/')
    expect(await screen.findByText(/The app's server isn't answering/)).toBeTruthy()
  })
})

describe('Applicants', () => {
  test('ranked as the server sends them, with score, suggestion and counts', async () => {
    serve({ 'GET /api/accounts': accounts, 'GET /api/jobs/job-backend': job() })
    open('/jobs/job-backend')
    const rows = (await screen.findAllByRole('row')).slice(1)
    expect(rows.map((r) => within(r).getAllByRole('cell')[0].textContent)).toEqual(['Ada Brook', 'Ben Ortiz', 'Cleo Park'])
    expect(within(rows[0]).getByText('9/10')).toBeTruthy()
    expect(within(rows[0]).getByText('Advance')).toBeTruthy()
    expect(within(rows[1]).getAllByRole('cell')[3].textContent).toBe('2 met · 1 not met · 1 not shown')
    expect(within(rows[2]).getByText('Not scored')).toBeTruthy()
    expect(screen.getByText('Scores by Claude')).toBeTruthy()
  })

  test('nothing shown for any must-have reads "Not enough to score", not 0/10', async () => {
    const empty = { id: 'app-4', name: 'Dan Lee', stage: 'Application review', appliedAt: '2026-12-04T09:00:00.000Z', score: { score: null, recommendation: 'maybe' as const, met: 0, partly: 0, notMet: 0, noEvidence: 4 } }
    serve({ 'GET /api/accounts': accounts, 'GET /api/jobs/job-backend': job({ applicants: [...job().applicants.slice(0, 2), empty] }) })
    open('/jobs/job-backend')
    const row = (await screen.findByRole('link', { name: 'Dan Lee' })).closest('tr')!
    expect(within(row).getByText('Not enough to score')).toBeTruthy()
    expect(within(row).queryByText(/\/10|Maybe/)).toBeNull()
    expect(within(row).getAllByRole('cell')[3].textContent).toBe('4 not shown')
  })

  test('an applicant to check by hand reads "Check by hand", with no number or counts', async () => {
    const clash = { id: 'app-4', name: 'Ruby Lee', stage: 'Application review', appliedAt: '2026-12-04T09:00:00.000Z', score: { score: null, checkByHand: true, recommendation: 'maybe' as const, met: 0, partly: 0, notMet: 0, noEvidence: 4 } }
    serve({ 'GET /api/accounts': accounts, 'GET /api/jobs/job-backend': job({ applicants: [...job().applicants.slice(0, 2), clash] }) })
    open('/jobs/job-backend')
    const row = (await screen.findByRole('link', { name: 'Ruby Lee' })).closest('tr')!
    expect(within(row).getByText('Check by hand')).toBeTruthy()
    expect(within(row).queryByText(/\/10|Maybe|not shown/)).toBeNull()
  })

  test('on a phone, Stage and Applied are hidden and each count gets its own unbroken line', async () => {
    serve({ 'GET /api/accounts': accounts, 'GET /api/jobs/job-backend': job() })
    open('/jobs/job-backend')
    const header = (await screen.findAllByRole('columnheader')).filter((h) => ['Stage', 'Applied'].includes(h.textContent || ''))
    expect(header).toHaveLength(2)
    for (const h of header) expect(h.className).toMatch(/\bhidden\b.*\bsm:table-cell\b/)
    const counts = within(screen.getAllByRole('row')[2]).getAllByRole('cell')[3]
    const parts = Array.from(counts.children)
    expect(parts).toHaveLength(3)
    for (const p of parts) expect(p.className).toBe('block whitespace-nowrap sm:inline')
  })

  test('Score sends one request and shows who Claude could not score', async () => {
    const calls = serve({
      'GET /api/accounts': accounts,
      'GET /api/jobs/job-backend': job(),
      'POST /api/jobs/job-backend/score': { scored: 0, failed: [{ id: 'app-3', name: 'Cleo Park', error: 'Claude declined to score this applicant. Read the profile yourself.', code: 'ai_refused' }], remaining: 0 },
    })
    open('/jobs/job-backend')
    await userEvent.click(await screen.findByRole('button', { name: 'Score 1 applicant' }))
    expect(await screen.findByText(/Cleo Park: Claude declined/)).toBeTruthy()
    expect(writes(calls).map((c) => c.key)).toEqual(['POST /api/jobs/job-backend/score'])
  })

  test('an AI error stops scoring with one sentence', async () => {
    serve({
      'GET /api/accounts': accounts,
      'GET /api/jobs/job-backend': job(),
      'POST /api/jobs/job-backend/score': fail(502, 'Anthropic didn\'t accept the AI key. Check ANTHROPIC_API_KEY in the .env file, then restart the app.', 'ai_key'),
    })
    open('/jobs/job-backend')
    await userEvent.click(await screen.findByRole('button', { name: 'Score 1 applicant' }))
    expect(await screen.findByText(/Anthropic didn't accept the AI key/)).toBeTruthy()
  })

  test('no must-haves yet: the editor is open and scoring waits for them', async () => {
    const calls = serve({
      'GET /api/accounts': accounts,
      'GET /api/jobs/job-backend': job({ mustHaves: [], applicants: job().applicants.map((a) => ({ ...a, score: null })) }),
      'PUT /api/jobs/job-backend/must-haves': { mustHaves: ['Postgres', 'Node.js'] },
    })
    open('/jobs/job-backend')
    const button = await screen.findByRole('button', { name: 'Score 3 applicants' })
    expect((button as HTMLButtonElement).disabled).toBe(true)
    await userEvent.type(screen.getByLabelText('Must-haves, one per line'), 'Postgres{enter}  {enter}Node.js')
    await userEvent.click(screen.getByRole('button', { name: 'Save must-haves' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'PUT /api/jobs/job-backend/must-haves')).toBe(true))
    expect(calls.find((c) => c.key === 'PUT /api/jobs/job-backend/must-haves')!.body).toEqual({ mustHaves: ['Postgres', 'Node.js'] })
  })

  test('an empty job', async () => {
    serve({ 'GET /api/accounts': accounts, 'GET /api/jobs/job-backend': job({ applicants: [] }) })
    open('/jobs/job-backend')
    expect(await screen.findByText('No active applicants for this job yet.')).toBeTruthy()
  })

  test('a huge job says the list is cut', async () => {
    const many = Array.from({ length: 2000 }, (_, i) => ({ id: `app-${i}`, name: `Applicant ${i}`, stage: null, appliedAt: null, score: null }))
    serve({ 'GET /api/accounts': accounts, 'GET /api/jobs/job-backend': job({ applicants: many, more: true }) })
    open('/jobs/job-backend')
    expect(await screen.findByText(/The list shows the first 2000/)).toBeTruthy()
  })
})

describe('Applicant', () => {
  test('profile and the breakdown, with "Not shown" for missing evidence', async () => {
    const calls = serve({ 'GET /api/accounts': accounts, 'GET /api/applications/app-2': application() })
    open('/applications/app-2')
    expect(await screen.findByRole('heading', { name: 'Ben Ortiz' })).toBeTruthy()
    expect(screen.getByText('6/10 · Suggests Maybe')).toBeTruthy()
    const onCall = screen.getByText('On-call').closest('tr')!
    expect(within(onCall).getByText('Not shown')).toBeTruthy()
    expect(within(onCall).getByText('The profile does not say.')).toBeTruthy()
    expect(writes(calls)).toEqual([])
  })

  test('an applicant with nothing shown reads "Not enough to score"', async () => {
    const none: FullScore = { ...fullScore, score: null, met: 0, notMet: 0, noEvidence: 4, results: fullScore.results.map((r) => ({ ...r, result: 'no_evidence' })) }
    serve({ 'GET /api/accounts': accounts, 'GET /api/applications/app-2': application({ score: none }) })
    open('/applications/app-2')
    expect(await screen.findByText('Not enough to score')).toBeTruthy()
    expect(screen.queryByText(/\/10/)).toBeNull()
  })

  test('an applicant whose profile uses their name reads "Check by hand", with no results or Score again', async () => {
    const clash: FullScore = { ...fullScore, score: null, checkByHand: true, met: 0, notMet: 0, noEvidence: 4, by: 'nobody', results: fullScore.results.map((r) => ({ ...r, result: 'no_evidence' })) }
    serve({ 'GET /api/accounts': accounts, 'GET /api/applications/app-2': application({ score: clash }) })
    open('/applications/app-2')
    expect(await screen.findByText("Check by hand: the profile uses the applicant's name")).toBeTruthy()
    expect(screen.queryByText(/\/10|by nobody|Not enough to score|Not shown/)).toBeNull()
    expect(screen.queryByRole('button', { name: /Score/ })).toBeNull()
    expect(screen.queryByRole('columnheader', { name: 'Must-have' })).toBeNull()
  })

  test('the Stage section shows the current stage next to Advance', async () => {
    serve({ 'GET /api/accounts': accounts, 'GET /api/applications/app-2': application() })
    open('/applications/app-2')
    const heading = await screen.findByRole('heading', { name: 'Stage' })
    const section = heading.closest('section')!
    expect(within(section).getByText('Application review')).toBeTruthy()
    expect(within(section).getByRole('button', { name: 'Advance to Phone screen' })).toBeTruthy()
    // The profile no longer repeats the stage.
    expect(screen.getAllByText('Application review')).toHaveLength(1)
  })

  test('Advance moves to the next stage on the click, once', async () => {
    const calls = serve({
      'GET /api/accounts': accounts,
      'GET /api/applications/app-2': application(),
      'POST /api/applications/app-2/advance': { stage: { id: 's2', title: 'Phone screen', type: 'Active' } },
    })
    open('/applications/app-2')
    await screen.findByRole('heading', { name: 'Ben Ortiz' })
    expect(writes(calls)).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Advance to Phone screen' }))
    expect(await screen.findByText('Moved to Phone screen in Ashby.')).toBeTruthy()
    expect(writes(calls)).toEqual([{ key: 'POST /api/applications/app-2/advance', body: { stageId: 's2' } }])
  })

  test('no Advance after the last stage, and no Reject button at all', async () => {
    serve({ 'GET /api/accounts': accounts, 'GET /api/applications/app-2': application({ nextStage: null }) })
    open('/applications/app-2')
    await screen.findByRole('heading', { name: 'Ben Ortiz' })
    expect(screen.queryByRole('button', { name: /Advance/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Reject|Archive|Email/i })).toBeNull()
  })

  test('a stage that changed in Ashby says so', async () => {
    serve({
      'GET /api/accounts': accounts,
      'GET /api/applications/app-2': application(),
      'POST /api/applications/app-2/advance': fail(409, 'The applicant\'s stage changed in Ashby since this page opened. Reload the page to see where they are now.', 'stage_changed'),
    })
    open('/applications/app-2')
    await userEvent.click(await screen.findByRole('button', { name: 'Advance to Phone screen' }))
    expect(await screen.findByText(/stage changed in Ashby/)).toBeTruthy()
  })

  test('Add note saves the text to Ashby, with a new id for each press', async () => {
    const calls = serve({ 'GET /api/accounts': accounts, 'GET /api/applications/app-2': application(), 'POST /api/applications/app-2/notes': { added: true } })
    open('/applications/app-2')
    for (let i = 0; i < 2; i++) {
      await userEvent.type(await screen.findByLabelText('Add note'), 'Strong Postgres answers.')
      await userEvent.click(screen.getByRole('button', { name: 'Save note to Ashby' }))
      expect(await screen.findByText('Saved to Ashby.')).toBeTruthy()
    }
    const sent = writes(calls).map((c) => c.body as { text: string; clickId: string })
    expect(sent.map((b) => b.text)).toEqual(['Strong Postgres answers.', 'Strong Postgres answers.'])
    expect(sent[0].clickId).toEqual(expect.any(String))
    expect(sent[1].clickId).not.toBe(sent[0].clickId)
  })

  test('Add note: pressing Save again after an error sends the same id', async () => {
    let n = 0
    const calls = serve({
      'GET /api/accounts': accounts,
      'GET /api/applications/app-2': application(),
      'POST /api/applications/app-2/notes': () => (n++ ? json({ added: true }) : json({ error: 'Ashby isn\'t answering right now.', code: 'app_down' }, 502)),
    })
    open('/applications/app-2')
    await userEvent.type(await screen.findByLabelText('Add note'), 'Strong Postgres answers.')
    await userEvent.click(screen.getByRole('button', { name: 'Save note to Ashby' }))
    expect(await screen.findByText(/Ashby isn't answering/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Save note to Ashby' }))
    expect(await screen.findByText('Saved to Ashby.')).toBeTruthy()
    const ids = writes(calls).map((c) => (c.body as { clickId: string }).clickId)
    expect(ids).toHaveLength(2)
    expect(ids[1]).toBe(ids[0])
  })

  test('Suggest slots: the chosen interviewers, and who could not be read', async () => {
    const calls = serve({
      'GET /api/accounts': accounts,
      'GET /api/applications/app-2': application(),
      'POST /api/applications/app-2/slots': {
        slots: [{ start: '2026-12-14T14:00:00.000Z', end: '2026-12-14T14:30:00.000Z' }],
        unreadable: ['priya.shah@example.com'],
        via: 'free_busy',
        timeZone: 'UTC',
      },
    })
    open('/applications/app-2')
    await screen.findByRole('heading', { name: 'Ben Ortiz' })
    await userEvent.selectOptions(screen.getByLabelText('Length'), '30')
    await userEvent.click(screen.getByRole('button', { name: 'Suggest slots' }))
    expect(await screen.findByText('Mon 14 Dec, 14:00–14:30')).toBeTruthy()
    expect(screen.getByText(/Couldn't read the calendar of Priya Shah/)).toBeTruthy()
    const sent = calls.find((c) => c.key === 'POST /api/applications/app-2/slots')!.body as { interviewers: string[]; minutes: number; timeZone: string }
    expect(sent.interviewers).toEqual(['tom.berg@example.com', 'priya.shah@example.com'])
    expect(sent.minutes).toBe(30)
    expect(typeof sent.timeZone).toBe('string')
  })

  test('Suggest slots with no shared free time says how far it looked', async () => {
    serve({
      'GET /api/accounts': accounts,
      'GET /api/applications/app-2': application(),
      'POST /api/applications/app-2/slots': { slots: [], unreadable: [], via: 'free_busy', timeZone: 'UTC' },
    })
    open('/applications/app-2')
    await userEvent.click(await screen.findByRole('button', { name: 'Suggest slots' }))
    expect(await screen.findByText('No time in the next 5 working days when everyone chosen is free.')).toBeTruthy()
  })

  test('Suggest slots without a calendar connected', async () => {
    serve({
      'GET /api/accounts': accounts,
      'GET /api/applications/app-2': application(),
      'POST /api/applications/app-2/slots': fail(409, 'Connect Google Calendar on the Connections page to suggest times.', 'not_connected'),
    })
    open('/applications/app-2')
    await userEvent.click(await screen.findByRole('button', { name: 'Suggest slots' }))
    expect(await screen.findByText('Connect Google Calendar on the Connections page to suggest times.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Go to Connections' })).toBeTruthy()
  })
})

describe('Connections', () => {
  test('shows each app\'s state with Connect and Disconnect', async () => {
    serve({ 'GET /api/accounts': accounts })
    open('/connections')
    expect(await screen.findByText(/Jobs and applicants · Connected/)).toBeTruthy()
    expect(screen.getByText(/free and busy times · Not connected/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Disconnect' })).toHaveLength(1)
  })

  test('in the demo, Connect puts the sample account back without Truto Link', async () => {
    const calls = serve({ 'GET /api/accounts': { ...accounts, demo: true }, 'POST /api/demo/connect': { connected: 'googlecalendar' } })
    open('/connections')
    expect(await screen.findByText('Demo: sample data')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/demo/connect')).toBe(true))
    expect(calls.find((c) => c.key === 'POST /api/demo/connect')!.body).toEqual({ integration: 'googlecalendar' })
    expect(calls.some((c) => c.key === 'POST /api/link-token')).toBe(false)
  })

  test('Disconnect asks first, then deletes the account', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const calls = serve({ 'GET /api/accounts': accounts, 'DELETE /api/accounts/acct-ashby': { disconnected: 'acct-ashby' } })
    open('/connections')
    await userEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'DELETE /api/accounts/acct-ashby')).toBe(true))
    expect(window.confirm).toHaveBeenCalledWith('Disconnect Ashby? The app forgets what it read from it.')
  })

  test('Disconnect does nothing when the recruiter says no', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const calls = serve({ 'GET /api/accounts': accounts })
    open('/connections')
    await userEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
    expect(writes(calls)).toEqual([])
  })
})
