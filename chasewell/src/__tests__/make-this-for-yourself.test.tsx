import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { currentLocation, renderApp, setupUser, stubApi } from './fixtures'

const SETUP = readFileSync(join(process.cwd(), 'SETUP.md'), 'utf8')

describe('Make this for yourself', () => {
  test('shows the prompt, rendered, with its sections and the line on how to use it', async () => {
    stubApi()
    renderApp('/make-this-for-yourself')
    // The page and its Markdown renderer load on first use, which takes longer than the default 1 s on a busy machine.
    expect(await screen.findByRole('heading', { level: 1, name: 'Make this for yourself' }, { timeout: 10_000 })).toBeTruthy()
    expect(screen.getByText(/^Paste this prompt into your coding agent in an empty folder, with your Truto API key ready\./)).toBeTruthy()
    // Every section of SETUP.md is on the page, as a heading.
    const sections = SETUP.split('\n').filter((line) => line.startsWith('## ')).map((line) => line.slice(3).trim())
    expect(sections.length).toBeGreaterThan(5)
    for (const title of sections) expect(screen.getByRole('heading', { name: title })).toBeTruthy()
    // Raw HTML in the prompt is never run.
    expect(document.querySelector('main script, main iframe')).toBe(null)
  })

  test('each Done when item reads as one sentence, with its checkbox hanging to the left', async () => {
    stubApi()
    renderApp('/make-this-for-yourself')
    await screen.findByRole('heading', { level: 1, name: 'Make this for yourself' }, { timeout: 10_000 })
    const items = [...document.querySelectorAll('main li')].filter((li) => li.querySelector(':scope > input[type=checkbox]'))
    expect(items.length).toBe(SETUP.split('\n').filter((line) => line.startsWith('- [ ] ')).length)
    for (const li of items) {
      // A flex or grid item would make each text run, code span and bold span its own column.
      expect(li.className).not.toMatch(/\b(flex|grid|inline-flex)\b/)
      expect(li.className).toMatch(/\bpl-6\b/)
      expect(li.querySelector('input')!.className).toMatch(/\babsolute\b/)
    }
  })

  test('Copy prompt puts the whole SETUP.md on the clipboard', async () => {
    stubApi()
    const { user, writeText } = setupUser()
    renderApp('/make-this-for-yourself')
    await user.click(await screen.findByRole('button', { name: 'Copy prompt' }))
    expect(writeText).toHaveBeenCalledWith(SETUP)
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy()
    expect(screen.queryByLabelText(/to copy the prompt/)).toBe(null)
  })

  test('when the browser refuses the clipboard, the prompt is selected with the keys to press', async () => {
    stubApi()
    const { user, writeText } = setupUser()
    writeText.mockRejectedValue(new DOMException('Not allowed', 'NotAllowedError'))
    renderApp('/make-this-for-yourself')
    await user.click(await screen.findByRole('button', { name: 'Copy prompt' }))
    const box = (await screen.findByLabelText(/Press (⌘|Ctrl) C to copy the prompt/)) as HTMLTextAreaElement
    expect(box.value).toBe(SETUP)
    expect(box.readOnly).toBe(true)
    expect(document.activeElement).toBe(box)
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, SETUP.length])
  })

  test('Download SETUP.md saves the same text as a file', async () => {
    stubApi()
    renderApp('/make-this-for-yourself')
    const link = (await screen.findByRole('link', { name: 'Download SETUP.md' })) as HTMLAnchorElement
    expect(link.getAttribute('download')).toBe('SETUP.md')
    const href = link.getAttribute('href')!
    expect(href.startsWith('data:text/markdown;charset=utf-8,')).toBe(true)
    expect(decodeURIComponent(href.slice(href.indexOf(',') + 1))).toBe(SETUP)
  })

  test('works with no server: the prompt is in the app itself', async () => {
    vi.restoreAllMocks()
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    renderApp('/make-this-for-yourself')
    expect(await screen.findByRole('button', { name: 'Copy prompt' })).toBeTruthy()
    expect(screen.getAllByRole('heading').length).toBeGreaterThan(5)
    // Only the sidebar and ⌘K read the server (and fail here); the page itself asks for nothing.
    const asked = fetch.mock.calls.map(([url]) => String(url))
    expect(asked.filter((url) => !/^\/api\/(accounts|collections|under-the-hood)/.test(url))).toEqual([])
  })

  test('the sidebar and ⌘K both open the page', async () => {
    stubApi()
    const { user } = setupUser()
    renderApp('/')
    await screen.findByText('Summit Smiles')
    const nav = screen.getAllByRole('link', { name: 'Make this for yourself' })[0]
    await user.click(nav)
    await waitFor(() => expect(currentLocation()).toBe('/make-this-for-yourself'))

    renderApp('/collections')
    await screen.findAllByText('Summit Smiles')
    await user.keyboard('{Control>}k{/Control}')
    const menu = await screen.findByRole('dialog', { name: 'Command menu' })
    await user.click(within(menu).getByRole('option', { name: 'Make this for yourself' }))
    await waitFor(() => expect(currentLocation()).toBe('/make-this-for-yourself'))
  })
})
