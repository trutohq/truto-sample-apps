// Adapted from Watermelon UI's "stats-2" (MIT, ui.watermelon.sh): a card
// with an accent bar that grows on hover, and a number that counts up.
import * as React from 'react'
import NumberFlow from '@number-flow/react'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { formatMoney } from '../../shared/format.mjs'

// A number that counts up from 0 when it first shows. Money keeps its cents,
// as everywhere else in the app; a screen reader gets the formatted value.
export function CountUp({ value, currency }: { value: number; currency?: string }) {
  const [shown, setShown] = React.useState(0)
  React.useEffect(() => {
    const id = requestAnimationFrame(() => setShown(value))
    return () => cancelAnimationFrame(id)
  }, [value])
  return (
    <>
      <span className="sr-only">{currency ? formatMoney(value, currency) : String(value)}</span>
      <NumberFlow
        value={shown}
        className="tabular"
        format={currency ? { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 } : undefined}
        locales="en-US"
        aria-hidden
      />
    </>
  )
}

export function StatCard({
  label,
  value,
  currency,
  hint,
  accent,
  icon,
}: {
  label: string
  value: number
  currency?: string
  hint: string
  accent: string
  icon: React.ReactNode
}) {
  return (
    <Card className="group relative overflow-hidden p-4 transition-shadow hover:shadow-md sm:p-6">
      <span
        aria-hidden
        className={cn('absolute top-[22%] left-0 h-[56%] w-[3px] rounded-r-full transition-all duration-500 group-hover:top-0 group-hover:h-full', accent)}
      />
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
        <span className="text-muted-foreground [&_svg]:size-[18px]">{icon}</span>
      </div>
      <p className="mt-3 text-[28px] leading-9 font-semibold tracking-tight sm:text-3xl">
        <CountUp value={value} currency={currency} />
      </p>
      <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
    </Card>
  )
}
