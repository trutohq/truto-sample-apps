import { describe, expect, test } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { remindMany, type RemindResult } from '@/lib/remind'
import { collectionsFixture, renderApp, stubApi } from './fixtures'

describe('remindMany', () => {
  test('reminds one at a time, in order, and skips who cannot be reminded, with the reason', async () => {
    const customers = collectionsFixture().customers
    const order: string[] = []
    let running = 0
    const summary = await remindMany(customers, async (c): Promise<RemindResult> => {
      running++
      expect(running).toBe(1)
      order.push(c.id)
      await new Promise((r) => setTimeout(r, 5))
      running--
      return c.id === '2' ? { ok: false, message: 'Rate limited' } : { ok: true }
    })
    expect(order).toEqual(['1', '2'])
    expect(summary.reminded.map((c) => c.id)).toEqual(['1'])
    expect(summary.failed).toEqual([{ customer: customers.find((c) => c.id === '2'), message: 'Rate limited' }])
    expect(summary.skipped.map((s) => [s.customer.id, s.reason])).toEqual([
      ['4', 'Already reminded today'],
      ['3', 'No HubSpot contact'],
    ])
  })

  test('skips a customer whose reminder history could not load', async () => {
    const customers = collectionsFixture().customers.map((c) => (c.id === '1' ? { ...c, historyUnavailable: true } : c))
    const order: string[] = []
    const summary = await remindMany(customers, async (c): Promise<RemindResult> => {
      order.push(c.id)
      return { ok: true }
    })
    expect(order).toEqual(['2'])
    expect(summary.skipped.find((s) => s.customer.id === '1')?.reason).toBe('Reminder history unavailable')
  })
})

describe('Remind selected', () => {
  test('writes one note per contact, one at a time, then shows what happened to each', async () => {
    const { markReminded } = stubApi()
    const calls: string[] = []
    let release: () => void = () => {}
    markReminded.mockImplementation(async (id: string) => {
      calls.push(id)
      // The first write waits, so the test can see the second has not started.
      if (id === '1') await new Promise<void>((r) => (release = r))
      if (id === '2') throw new Error('HubSpot answered 429')
      return { note: { id: `n-${id}`, text: 'Payment reminder sent', at: new Date().toISOString() }, lastReminder: new Date().toISOString() }
    })
    const user = userEvent.setup()
    renderApp('/collections')
    await screen.findByText('Summit Smiles')
    // X selects the focused row; checkboxes select the others.
    await user.keyboard('jx')
    await user.click(screen.getByRole('checkbox', { name: 'Select Pinecrest Implants' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Riverside Dental' }))
    const bar = screen.getByRole('region', { name: 'Selected customers' })
    expect(bar.textContent).toContain('3 selected')

    await user.click(within(bar).getByRole('button', { name: 'Remind selected' }))
    await screen.findByText('Reminding 1 of 2…')
    expect(calls).toEqual(['1'])
    // While it runs, the selection stays as it is: Esc and X change nothing, and the boxes are off.
    await user.keyboard('{Escape}x')
    expect(screen.getByRole('region', { name: 'Selected customers' }).textContent).toContain('Reminding 1 of 2…')
    const box = screen.getByRole('checkbox', { name: 'Select Pinecrest Implants' }) as HTMLInputElement
    expect(box.disabled).toBe(true)
    expect(box.checked).toBe(true)
    release()

    const summary = await screen.findByRole('dialog', { name: 'Reminders noted' })
    expect(calls).toEqual(['1', '2'])
    expect(summary.textContent).toContain('1 noted in HubSpot, 1 skipped, 1 failed.')
    expect(within(summary).getByText('Skipped: No HubSpot contact')).toBeTruthy()
    expect(within(summary).getByText('Failed: HubSpot answered 429')).toBeTruthy()
    // The bulk run shows its summary, not a toast for each reminder.
    expect(screen.queryByText('Reminder noted for Summit Smiles')).toBeNull()
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Selected customers' })).toBeNull())
  })
})
