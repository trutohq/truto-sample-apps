import type { Source } from '@/lib/api'
import { RowsTable } from './RowsTable'

// The records the answer was worked out from, per table.
export function SourceRows({ sources }: { sources: Source[] }) {
  if (!sources.length) return null
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold">Rows behind the answer</h3>
      {sources.map((s) => (
        <details key={s.table} className="rounded border border-gray-200 p-3">
          <summary className="cursor-pointer text-sm">
            {s.label} ({s.row_count.toLocaleString('en-US')})
          </summary>
          <div className="mt-2">
            <RowsTable columns={['id', ...s.columns]} rows={s.rows} total={s.row_count} />
          </div>
        </details>
      ))}
    </section>
  )
}
