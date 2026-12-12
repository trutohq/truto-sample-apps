import { describe, expect, test } from 'vitest'
import { noteForScreen } from '@/lib/remind'
import { reminderNoteText } from '../../shared/reminder.mjs'

// The reminder history shows the stored HubSpot note with money as the rest of the app does.
describe('noteForScreen', () => {
  const note = (invoices: { number: string; balance: number }[]) => reminderNoteText({ date: '2026-12-12', invoices })

  test('shows each invoice with formatted money', () => {
    expect(noteForScreen(note([{ number: '1018', balance: 4050 }]))).toBe('For invoice #1018 ($4,050.00)')
    expect(noteForScreen(note([{ number: '1018', balance: 4050 }, { number: '1033', balance: 925 }]))).toBe('For invoices #1018 ($4,050.00), #1033 ($925.00)')
  })

  test('keeps an invoice whose number has a space or brackets', () => {
    expect(noteForScreen(note([{ number: 'INV 7', balance: 12 }, { number: '1018', balance: 4050 }]))).toBe('For invoices #INV 7 ($12.00), #1018 ($4,050.00)')
    expect(noteForScreen(note([{ number: 'A (2)', balance: 5 }]))).toBe('For invoice #A (2) ($5.00)')
  })

  test('shows other text, and notes it cannot read whole, as they are', () => {
    expect(noteForScreen('Called about the crowns')).toBe('Called about the crowns')
    expect(noteForScreen('Payment reminder sent on 12 Dec 2026 for invoice #1018')).toBe('Payment reminder sent on 12 Dec 2026 for invoice #1018')
  })
})
