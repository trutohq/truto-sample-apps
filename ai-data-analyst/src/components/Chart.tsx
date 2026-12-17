import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Chart as ChartData } from '@/lib/api'
import { cell, columnLabel } from '@/lib/format'
import { RowsTable } from './RowsTable'

const COLOR = '#2563eb'
const compact = (n: number) => n.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 })

export function Chart({ chart }: { chart: ChartData }) {
  return (
    <figure className="space-y-2">
      <figcaption className="text-sm font-semibold">{chart.title}</figcaption>
      {chart.type === 'number' && <p className="text-3xl font-semibold">{chart.value === null ? 'None' : cell(chart.value)}</p>}
      {chart.type === 'table' && <RowsTable columns={chart.columns} rows={chart.rows} total={chart.row_count} answer />}
      {(chart.type === 'bar' || chart.type === 'line') && (
        // Bars lie flat, one row each, so every label has room on a phone too.
        <div className="w-full" style={{ height: chart.type === 'bar' ? Math.max(160, chart.rows.length * 36 + 48) : 256 }} data-testid="chart">
          <ResponsiveContainer width="100%" height="100%">
            {chart.type === 'bar' ? (
              <BarChart data={chart.rows} layout="vertical" margin={{ top: 8, right: 16, bottom: 8, left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 12 }} tickFormatter={compact} />
                <YAxis type="category" dataKey={chart.x} interval={0} width={150} tick={{ fontSize: 12 }} />
                <Tooltip formatter={(v) => cell(v as number)} />
                <Bar dataKey={chart.y} name={columnLabel(chart.y)} fill={COLOR} />
              </BarChart>
            ) : (
              <LineChart data={chart.rows} margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey={chart.x} tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} tickFormatter={compact} />
                <Tooltip formatter={(v) => cell(v as number)} />
                <Line dataKey={chart.y} name={columnLabel(chart.y)} stroke={COLOR} dot={false} />
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  )
}
