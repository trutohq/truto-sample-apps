// Which of the Collections table's optional columns fit, so the customer's
// name keeps room to be read. The table follows its own width, not the
// window's: from 1024 px the sidebar takes 232 px, so the table is narrower
// at 1024 than at 800.

export const NAME_MIN = 200
// Always shown: the select box, Owed, Days overdue and the row actions.
export const FIXED_WIDTH = 40 + 112 + 148 + 76
// Shown while they fit, in this order: when the customer was last chased,
// then how old the oldest invoice is, then how many invoices are open.
export const OPTIONAL: { id: 'lastReminder' | 'oldestDue' | 'open'; width: number }[] = [
  { id: 'lastReminder', width: 124 },
  { id: 'oldestDue', width: 116 },
  { id: 'open', width: 84 },
]

// The table's width before it is measured, from the window's: the page's
// padding, and from 1024 px the sidebar and the content surface's margins.
export function estimateTableWidth(windowWidth: number) {
  return windowWidth >= 1024 ? windowWidth - 306 : windowWidth - 64
}

// Column visibility for TanStack Table. `width` is the measured table width,
// or null before the first measurement (then the window's width is used).
export function columnsFor(width: number | null, windowWidth: number): Record<string, boolean> {
  let room = (width ?? estimateTableWidth(windowWidth)) - FIXED_WIDTH - NAME_MIN
  const visible: Record<string, boolean> = {}
  for (const column of OPTIONAL) {
    const fits = room >= column.width
    visible[column.id] = fits
    if (fits) room -= column.width
    else room = -1
  }
  return visible
}
