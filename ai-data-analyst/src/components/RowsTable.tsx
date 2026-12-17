import type { Row } from '@/lib/api'
import { cell, columnLabel } from '@/lib/format'

export function RowsTable({ columns, rows, total, caption }: { columns: string[]; rows: Row[]; total: number; caption?: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        {caption && <caption className="mb-1 text-left text-xs text-gray-600">{caption}</caption>}
        <thead>
          <tr className="border-b border-gray-200">
            {columns.map((c) => (
              <th key={c} scope="col" className="px-2 py-1 font-semibold whitespace-nowrap">
                {columnLabel(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={String(row.id ?? i)} className="border-b border-gray-100">
              {columns.map((c) => (
                <td key={c} className="px-2 py-1 align-top">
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
