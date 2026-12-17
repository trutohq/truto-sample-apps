import type { Row } from '@/lib/api'
import { cell, columnLabel } from '@/lib/format'

const oneWord = (v: unknown) => typeof v === 'string' && !/\s/.test(v.trim())
const text = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : '')

// A text column whose every value starts another column's value in the same
// row says nothing new (a company name at the start of each deal name), so the
// table leaves it out and keeps the width for the rest.
export function repeatedColumns(columns: string[], rows: Row[]): Set<string> {
  const out = new Set<string>()
  if (!rows.length) return out
  for (const c of columns) {
    if (!rows.some((r) => text(r[c]))) continue
    const covered = columns.some((other) => other !== c && !out.has(other) && rows.every((r) => !text(r[c]) || text(r[other]).startsWith(text(r[c]))))
    if (covered) out.add(c)
  }
  return out
}

const isAmount = (c: string) => /amount/.test(c)

// When every row has the same currency and the table has an amount column,
// the currency goes into the amount headings ("Monthly amount (USD)") instead
// of a column of its own.
export function sharedCurrency(columns: string[], rows: Row[]): string | null {
  if (!rows.length || !columns.includes('currency') || !columns.some(isAmount)) return null
  const values = new Set(rows.map((r) => text(r.currency)))
  const [only] = values
  return values.size === 1 && only ? only.toUpperCase() : null
}

export function RowsTable({ columns: all, rows, total, caption }: { columns: string[]; rows: Row[]; total: number; caption?: string }) {
  const hidden = repeatedColumns(all, rows)
  const currency = sharedCurrency(all, rows)
  if (currency) hidden.add('currency')
  const columns = all.filter((c) => !hidden.has(c))
  const label = (c: string) => (currency && isAmount(c) ? `${columnLabel(c)} (${currency})` : columnLabel(c))
  // Number columns stay on one line and line up on the right. Text wraps only
  // at spaces, and a value without spaces (a date, an id, a status) stays on
  // one line: a word is never split. A table wider than the screen scrolls
  // sideways.
  const numeric = Object.fromEntries(columns.map((c) => [c, rows.some((r) => typeof r[c] === 'number') && rows.every((r) => r[c] === null || r[c] === undefined || typeof r[c] === 'number')]))
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        {caption && <caption className="mb-1 text-left text-xs text-gray-600">{caption}</caption>}
        <thead>
          <tr className="border-b border-gray-200">
            {columns.map((c) => (
              <th key={c} scope="col" className={`px-1.5 py-1 align-bottom font-semibold ${numeric[c] ? 'text-right' : ''}`}>
                {label(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={String(row.id ?? i)} className="border-b border-gray-100">
              {columns.map((c) => (
                <td key={c} className={`px-1.5 py-1 align-top ${numeric[c] ? 'text-right whitespace-nowrap tabular-nums' : oneWord(row[c]) ? 'whitespace-nowrap' : ''}`}>
                  {cell(row[c])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {total > rows.length && (
        <p className="mt-1 text-xs text-gray-600">
          Showing {rows.length.toLocaleString('en-US')} of {total.toLocaleString('en-US')} rows.
        </p>
      )}
    </div>
  )
}
