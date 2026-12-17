import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { APPS, renderApp, stubApi } from './render'

const account = (over = {}) => ({ id: 'acc-1', status: 'active', read_at: '2026-12-17T10:00:00Z', counts: { 'HubSpot deals': 120, 'HubSpot companies': 40 }, truncated: [], error: null, ...over })

describe('Connections page', () => {
  it('offers Connect for each app that is not connected, and none in the demo', async () => {
    stubApi({ 'GET /api/status': { demo: false, free_questions: true, apps: APPS }, 'GET /api/connections': { connections: APPS.map((a) => ({ ...a, account: null })) } })
    renderApp('/connections')
    expect(await screen.findByRole('button', { name: 'Connect HubSpot' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Connect Stripe' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Connect Zendesk' })).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Read the apps again' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows counts, the 5,000-row note and an app error in plain words', async () => {
    stubApi({
      'GET /api/status': { demo: true, free_questions: false, apps: APPS },
      'GET /api/connections': {
        connections: [
          { ...APPS[0], account: account() },
          { ...APPS[1], account: null },
          { ...APPS[2], account: account({ id: 'acc-3', counts: { 'Zendesk tickets': 5000 }, truncated: ['Zendesk tickets'], error: { error: 'Zendesk is busy. Try again in a minute.', code: 'app_busy', details: '429 from Zendesk' } }) },
        ],
      },
    })
    renderApp('/connections')
    expect(await screen.findByText('120 deals · 40 companies')).toBeTruthy()
    expect(screen.getByText(/Only the first 5,000 of these were read: Zendesk tickets/)).toBeTruthy()
    expect(screen.getByText('Zendesk is busy. Try again in a minute.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Connect/ })).toBeNull()
    // The raw words behind the read error open under "Show details".
    expect(screen.queryByText('429 from Zendesk')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Show details' }))
    expect(screen.getByText('429 from Zendesk')).toBeTruthy()
  })

  it('offers Reconnect when the app signed the account out', async () => {
    stubApi({
      'GET /api/status': { demo: false, free_questions: true, apps: APPS },
      'GET /api/connections': { connections: [{ ...APPS[0], account: account({ status: 'reconnect' }) }, { ...APPS[1], account: null }, { ...APPS[2], account: null }] },
    })
    renderApp('/connections')
    expect(await screen.findByRole('button', { name: 'Reconnect HubSpot' })).toBeTruthy()
  })

  it('reads the apps again with a POST, and shows a Truto error plainly', async () => {
    const calls = stubApi({
      'GET /api/status': { demo: false, free_questions: true, apps: APPS },
      'GET /api/connections': { connections: [{ ...APPS[0], account: account() }, { ...APPS[1], account: null }, { ...APPS[2], account: null }] },
      'POST /api/refresh': { status: 502, json: { error: 'Truto refused the API token. Check TRUTO_API_TOKEN in the .env file.', code: 'truto_token' } },
    })
    renderApp('/connections')
    await userEvent.click(await screen.findByRole('button', { name: 'Read the apps again' }))
    expect(await screen.findByText(/Truto refused the API token/)).toBeTruthy()
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/refresh')).toBe(true)
  })
})
