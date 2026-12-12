import { describe, expect, it } from 'vitest'
import { columnsFor, estimateTableWidth, FIXED_WIDTH, NAME_MIN, OPTIONAL } from '@/lib/columns'

// Widths measured in the demo: the Customers table is 736 px wide in an
// 800 px window, 718 px at 1024 (the sidebar shows from there) and 974 px at 1280.
const MEASURED = { 800: 736, 1024: 718, 1280: 974, 1440: 1120 }

function nameWidth(width: number, visible: Record<string, boolean>) {
  return width - FIXED_WIDTH - OPTIONAL.filter((c) => visible[c.id]).reduce((sum, c) => sum + c.width, 0)
}

describe('columnsFor', () => {
  it.each([800, 1024] as const)('keeps the name readable in a %i px window', (w) => {
    const visible = columnsFor(MEASURED[w], w)
    expect(visible).toEqual({ lastReminder: true, oldestDue: false, open: false })
    expect(nameWidth(MEASURED[w], visible)).toBeGreaterThanOrEqual(NAME_MIN)
  })

  it.each([1280, 1440] as const)('shows every column in a %i px window', (w) => {
    expect(columnsFor(MEASURED[w], w)).toEqual({ lastReminder: true, oldestDue: true, open: true })
  })

  it('drops the optional columns in order as the table narrows', () => {
    expect(columnsFor(FIXED_WIDTH + NAME_MIN + 124 + 116, 0)).toEqual({ lastReminder: true, oldestDue: true, open: false })
    expect(columnsFor(FIXED_WIDTH + NAME_MIN + 123, 0)).toEqual({ lastReminder: false, oldestDue: false, open: false })
  })

  it('never shows a later column once an earlier one is hidden', () => {
    // 214 px spare: Last reminder (124) fits, Oldest due (116) does not, and Invoices (84) would.
    expect(columnsFor(FIXED_WIDTH + NAME_MIN + 214, 0)).toEqual({ lastReminder: true, oldestDue: false, open: false })
  })

  it('uses the window width before the table is measured', () => {
    expect(estimateTableWidth(800)).toBe(MEASURED[800])
    expect(estimateTableWidth(1024)).toBe(MEASURED[1024])
    expect(estimateTableWidth(1280)).toBe(MEASURED[1280])
    expect(columnsFor(null, 1024)).toEqual(columnsFor(MEASURED[1024], 1024))
    expect(columnsFor(null, 1440)).toEqual({ lastReminder: true, oldestDue: true, open: true })
  })
})
