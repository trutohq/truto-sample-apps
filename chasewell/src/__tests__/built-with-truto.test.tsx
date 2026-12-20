import { describe, expect, test, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { api } from '@/lib/api'
import { accountsFixture, renderApp, setupUser, stubApi } from './fixtures'

const TAGS = 'utm_source=chasewell&utm_medium=piece&utm_campaign=chasewell'

describe('Built with Truto', () => {
  test('the sidebar and the setup page link to Truto sign-up, tagged as Chasewell', async () => {
    stubApi()
    renderApp('/make-this-for-yourself')
    await screen.findByRole('heading', { level: 1, name: 'Make this for yourself' }, { timeout: 10_000 })
    // The rendered SETUP.md prompt keeps its own plain link: it goes into other people's coding agents.
    const links = [screen.getByRole('link', { name: /Built with Truto/ }), screen.getByRole('link', { name: 'No account? Start free on Truto' })]
    for (const a of links) {
      expect(a.getAttribute('href')).toBe(`https://app.truto.one/signup?${TAGS}`)
      expect(a.getAttribute('rel')).toContain('noreferrer')
    }
  })

  test('in the demo, MCP links are labelled as sample links', async () => {
    stubApi()
    vi.spyOn(api, 'accounts').mockResolvedValue({ ...accountsFixture, workspace: { ...accountsFixture.workspace, demo: true } })
    vi.spyOn(api, 'createMcp').mockResolvedValue({ expiresAt: '2027-01-01T00:00:00Z', snippets: { claudeCode: 'claude mcp add …', cursor: '{}' } } as never)
    const { user } = setupUser()
    renderApp('/agent')
    await user.click(await screen.findByRole('button', { name: /Create MCP servers/ }))
    const label = await screen.findByTestId('sample-links')
    expect(label.textContent).toMatch(/Sample links/)
    expect(label.querySelector('a')!.getAttribute('href')).toContain(TAGS)
  })
})
