import type { Row } from '@/lib/api'
import { cell, columnLabel } from '@/lib/format'

export function RowsTable({ columns, rows, total, caption }: { columns: string[]; rows: Row[]; total: number; caption?: string }) {
  // Number columns stay on one line and line up on the right; text wraps, so
  // the table fits a phone's width.
  const numeric = Object.fromEntries(columns.map((c) => [c, rows.some((r) => typeof r[c] === 'number') && rows.every((r) => r[c] === null || r[c] === undefined || typeof r[c] === 'number')]))
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        {caption && <caption className="mb-1 text-left text-xs text-gray-600">{caption}</caption>}
        <thead>
          <tr className="border-b border-gray-200">
            {columns.map((c) => (
              <th key={c} scope="col" className={`px-1.5 py-1 align-bottom font-semibold ${numeric[c] ? 'text-right' : ''}`}>
                {columnLabel(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={String(row.id ?? i)} className="border-b border-gray-100">
              {columns.map((c) => (
                <td key={c} className={`px-1.5 py-1 align-top ${numeric[c] ? 'text-right whitespace-nowrap tabular-nums' : 'wrap-anywhere'}`}>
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
