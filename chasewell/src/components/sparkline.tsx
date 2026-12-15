import { cn } from '@/lib/utils'
import { formatMoney } from '../../shared/format.mjs'

// The outstanding balance over the last weeks, as a small line with a soft
// fill under it. In the accent when the balance fell, in the muted text
// colour when it rose: a rising debt is not good news.
export function Sparkline({
  points,
  currency,
  falling,
  className,
}: {
  points: { date: string; amount: number }[]
  currency: string | null
  // The same reading as the change line next to it.
  falling: boolean
  className?: string
}) {
  if (points.length < 2) return null
  const W = 128
  const H = 40
  const PAD = 3
  const amounts = points.map((p) => p.amount)
  const min = Math.min(...amounts)
  const max = Math.max(...amounts)
  const span = max - min || 1
  const xy = points.map((p, i) => [(i / (points.length - 1)) * W, PAD + (1 - (p.amount - min) / span) * (H - PAD * 2)] as const)
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const colour = falling ? 'var(--mint)' : 'var(--muted-foreground)'
  const [lastX, lastY] = xy.at(-1)!
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={cn('overflow-visible', className)}
      role="img"
      aria-label={`Outstanding over ${points.length - 1} weeks: ${formatMoney(amounts[0], currency)} to ${formatMoney(amounts.at(-1)!, currency)}`}
    >
      <title>Estimated from invoice dates</title>
      <defs>
        <linearGradient id="spark-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={colour} stopOpacity="0.22" />
          <stop offset="100%" stopColor={colour} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${W},${H} L0,${H} Z`} fill="url(#spark-fill)" />
      <path d={line} fill="none" stroke={colour} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <circle cx={lastX} cy={lastY} r="2.5" fill={colour} />
    </svg>
  )
}

// "Down 12% vs 30 days ago"; null when there is nothing to compare with.
export function changeLabel(change: number | null | undefined) {
  if (change == null || !Number.isFinite(change)) return null
  const pct = Math.round(Math.abs(change) * 100)
  if (pct === 0) return 'Same as 30 days ago'
  return `${change < 0 ? 'Down' : 'Up'} ${pct}% vs 30 days ago`
}
