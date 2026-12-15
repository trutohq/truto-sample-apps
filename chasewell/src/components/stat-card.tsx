import * as React from 'react'
import NumberFlow from '@number-flow/react'
import { currencyDigits, formatMoney } from '../../shared/format.mjs'

// A number that counts up from 0 when it first shows. Money keeps its currency's decimals,
// as everywhere else in the app; a screen reader gets the formatted value.
// NumberFlow follows prefers-reduced-motion by itself.
export function CountUp({ value, currency, cents = true }: { value: number; currency?: string; cents?: boolean }) {
  const [shown, setShown] = React.useState(0)
  React.useEffect(() => {
    const id = requestAnimationFrame(() => setShown(value))
    return () => cancelAnimationFrame(id)
  }, [value])
  const digits = cents ? currencyDigits(currency) : 0
  return (
    <>
      <span className="sr-only">{currency ? formatMoney(value, currency) : String(value)}</span>
      <NumberFlow
        value={shown}
        className="tabular"
        format={currency ? { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits } : undefined}
        locales="en-US"
        transformTiming={{ duration: 700, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }}
        spinTiming={{ duration: 700, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }}
        aria-hidden
      />
    </>
  )
}
