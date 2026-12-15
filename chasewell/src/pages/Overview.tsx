import * as React from 'react'
import { Link, useNavigate } from 'react-router'
import { motion } from 'motion/react'
import { ArrowRight, BellRing, Loader2, PartyPopper, Sparkle } from 'lucide-react'
import { BUCKET_COLOR, DaysLabel } from '@/components/age'
import { Amounts } from '@/components/amounts'
import { Avatar } from '@/components/avatar'
import { DrawnCheck } from '@/components/drawn-check'
import { PageHeader, RefreshButton } from '@/components/shell'
import { DataNotes, EmptyState, LoadError, MissingHistoryNote, NothingOwed } from '@/components/states'
import { Button } from '@/components/ui/button'
import { Card, SectionTitle } from '@/components/ui/card'
import { Skeleton, Tooltip } from '@/components/ui/misc'
import type { Collections, Customer } from '@/lib/api'
import { gsap, SplitText, useGSAP, whenMotionAllowed } from '@/lib/gsap'
import { useCollections, useRefreshCollections } from '@/lib/hooks'
import { cannotRemind, useRemind } from '@/lib/remind'
import { withShortcut } from '@/lib/shortcuts'
import { useUi } from '@/lib/ui'
import { cn } from '@/lib/utils'
import { changeLabel, Sparkline } from '@/components/sparkline'
import { matchesFilters } from './Collections'
import { formatMoney, listText } from '../../shared/format.mjs'
import { insightOf } from '../../shared/insight.mjs'

const ease = [0.16, 1, 0.3, 1] as const

// Money in `currency` (a plain number with decimals when the home currency is
// unknown), or a count when `money` is false.
const formatValue = (value: number, money: boolean, currency: string | null) => (money ? formatMoney(value, currency) : Math.round(value).toLocaleString('en-US'))

// A number the intro counts up. Its text is set here, not by React's
// children, so the intro can write to it and a new value always wins.
// `currency` makes it money; null is money in an unknown home currency.
function Counter({ value, currency }: { value: number; currency?: string | null }) {
  const ref = React.useRef<HTMLSpanElement>(null)
  const money = currency !== undefined
  React.useLayoutEffect(() => {
    if (ref.current) ref.current.textContent = formatValue(value, money, currency ?? null)
  }, [value, money, currency])
  return <span ref={ref} data-count={value} data-money={money ? '1' : undefined} data-currency={currency || ''} className="tabular" />
}

// "Includes €3,200.00 and ¥120,000 in other currencies, at QuickBooks'
// exchange rates." Null when every open invoice is in the home currency.
export function otherCurrenciesLine(data: Pick<Collections, 'currency' | 'otherCurrencies'>) {
  const others = data.otherCurrencies || []
  if (!others.length) return null
  const amounts = others.map((o) => formatMoney(o.outstanding, o.currency))
  const shown = amounts.length > 3 ? [...amounts.slice(0, 2), `${amounts.length - 2} more`] : amounts
  if (!data.currency) return `In your home currency, at QuickBooks' exchange rates. Includes ${listText(shown)}.`
  return `Includes ${listText(shown)} in other currencies, at QuickBooks' exchange rates.`
}

// The Overview intro, once per visit and under a second: the insight reveals
// word by word, the totals count up, the ageing strip grows left to right and
// the Chase first rows come in one after another.
let introPlayed = false
function useIntro(scope: React.RefObject<HTMLDivElement | null>, ready: boolean) {
  useGSAP(
    () => {
      if (!ready || introPlayed) return
      return whenMotionAllowed(() => {
        const split = SplitText.create('[data-intro="insight"]', { type: 'words' })
        // Marked as played once it has run to the end (React's development
        // mode mounts twice, and the first mount is undone at once).
        const tl = gsap.timeline({ defaults: { ease: 'power3.out' }, onComplete: () => void (introPlayed = true) })
        tl.from(split.words, { opacity: 0, y: 4, filter: 'blur(3px)', duration: 0.3, stagger: 0.02 }, 0)
        for (const el of gsap.utils.toArray<HTMLElement>('[data-count]')) {
          const target = Number(el.dataset.count)
          const money = el.dataset.money === '1'
          const currency = el.dataset.currency || null
          const n = { v: 0 }
          tl.to(n, { v: target, duration: 0.8, ease: 'expo.out', onUpdate: () => void (el.textContent = formatValue(n.v, money, currency)), onComplete: () => void (el.textContent = formatValue(target, money, currency)) }, 0.05)
        }
        tl.from('[data-intro="segment"]', { scaleX: 0, transformOrigin: 'left center', duration: 0.45, stagger: 0.07 }, 0.15)
        tl.from('[data-intro="row"]', { opacity: 0, y: 6, duration: 0.3, stagger: 0.05, clearProps: 'all' }, 0.2)
        return () => split.revert()
      })
    },
    { scope, dependencies: [ready] }
  )
}

function Insight({ data }: { data: Collections }) {
  const insight = insightOf(data)
  if (!insight) return null
  return (
    <p className="mb-8 flex items-start gap-2 text-[13px] sm:items-center">
      <Sparkle className="mt-0.5 size-3.5 shrink-0 text-primary sm:mt-0" />
      <span className="min-w-0">
        {/* Keyed by their text: the intro splits them into words, so new text gets a new element. */}
        <span key={insight.lead} data-intro="insight" className="font-medium">
          {insight.lead}
        </span>{' '}
        <span key={insight.start} data-intro="insight" className="text-muted-foreground">
          {insight.start}
        </span>
        {insight.customerId && (
          <>
            {' '}
            <Link to={`/collections?customer=${encodeURIComponent(insight.customerId)}`} className="font-medium whitespace-nowrap text-primary hover:underline">
              Open
            </Link>
          </>
        )}
      </span>
    </p>
  )
}

// The hero: what Northwind Dental is owed, then the overdue share and the customer count.
function Hero({ data }: { data: Collections }) {
  const { outstanding, overdue, customers } = data.summary
  const points = data.trend?.points || []
  const change = data.trend?.change ?? null
  const label = changeLabel(change)
  const others = otherCurrenciesLine(data)
  const falling = change != null ? change < 0 : (points.at(-1)?.amount ?? 0) <= (points[0]?.amount ?? 0)
  return (
    // The stats sit beside the total only where both fit with a 7-figure total; narrower, they go under it.
    <section data-hero className="@container mb-10">
      <div className="grid gap-6 @min-[60rem]:grid-cols-[minmax(0,1fr)_auto] @min-[60rem]:items-end">
        <div data-hero-total className="relative min-w-0">
          {/* A soft glow behind the number, in dark mode only, clipped to the hero so it never tints the ageing bar. */}
          <span aria-hidden className="pointer-events-none absolute -top-10 -left-10 hidden h-[calc(100%+2.5rem)] w-80 overflow-hidden dark:block">
            <span className="absolute inset-x-0 top-0 h-40 bg-[radial-gradient(closest-side,var(--glow),transparent)]" />
          </span>
          <p className="relative text-[13px] text-muted-foreground">Outstanding</p>
          <div className="relative mt-1 flex flex-wrap items-end gap-x-6 gap-y-2">
            <p className="text-[40px] leading-[1.05] font-semibold tracking-[-0.03em] sm:text-[56px]">
              <Counter value={outstanding} currency={data.currency} />
            </p>
            <Sparkline points={points} currency={data.currency} falling={falling} className="mb-1.5 h-8 w-20 shrink-0 sm:mb-2 sm:h-10 sm:w-32" />
          </div>
          {label && <p className={cn('relative mt-1.5 text-xs font-medium', falling ? 'text-primary' : 'text-muted-foreground')}>{label}</p>}
          {others && <p className="relative mt-1 text-xs text-muted-foreground">{others}</p>}
        </div>
        <dl data-hero-stats className="flex gap-8 sm:gap-10">
          <div>
            <dt className="text-[13px] text-muted-foreground">Overdue</dt>
            <dd className="mt-1 text-xl font-semibold tracking-[-0.015em]">
              <Counter value={overdue} currency={data.currency} />
            </dd>
            <dd className="text-xs text-muted-foreground">{outstanding ? Math.round((overdue / outstanding) * 100) : 0}% of the total</dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted-foreground">Customers who owe you</dt>
            <dd className="mt-1 text-xl font-semibold tracking-[-0.015em]">
              <Counter value={customers} />
            </dd>
            <dd className="text-xs text-muted-foreground">With an open balance</dd>
          </div>
        </dl>
      </div>
    </section>
  )
}

// Ageing by customer: each customer counts in the bucket of their oldest open
// invoice, with everything they owe. That is the rule the Collections age
// filter uses, so a segment's amount and count match the list its click opens.
export function ageingSegments(data: Collections) {
  return data.ageing.map((b) => {
    const customers = data.customers.filter((c) => matchesFilters(c, { buckets: [b.key], reminded: null, hubspot: null }, ''))
    return { key: b.key, label: b.label, amount: customers.reduce((s, c) => s + c.owed, 0), customers: customers.length }
  })
}

const LEGEND_GAP = 16

// Where each ageing legend item goes so it starts under its own segment: the
// segment's left edge, moved right only as far as the item before it needs,
// and back left only as far as the items after it need. Null when the items do
// not fit side by side, or before the browser has laid the bar out.
export function legendPositions(starts: number[], widths: number[], width: number, gap = LEGEND_GAP) {
  if (!(width > 0) || widths.some((w) => !(w > 0))) return null
  if (widths.reduce((s, w) => s + w, 0) + gap * (widths.length - 1) > width) return null
  const lefts = starts.map((s) => Math.max(0, s))
  for (let i = 1; i < lefts.length; i++) lefts[i] = Math.max(lefts[i], lefts[i - 1] + widths[i - 1] + gap)
  for (let i = lefts.length - 1; i >= 0; i--) lefts[i] = Math.min(lefts[i], i === lefts.length - 1 ? width - widths[i] : lefts[i + 1] - gap - widths[i])
  return lefts.map((l) => Math.round(l))
}

// Measures the bar and the legend, and places the legend with legendPositions.
function useLegendLayout(keys: string[]) {
  const bar = React.useRef<HTMLElement>(null)
  const legend = React.useRef<HTMLUListElement>(null)
  const [layout, setLayout] = React.useState<{ lefts: number[]; height: number } | null>(null)
  const signature = keys.join()
  React.useLayoutEffect(() => {
    const ul = legend.current
    const nav = bar.current
    if (!ul || !nav || typeof ResizeObserver === 'undefined') return
    const place = () => {
      const segments = new Map([...nav.querySelectorAll<HTMLElement>('[data-segment]')].map((a) => [a.dataset.segment, a.offsetLeft]))
      // A bucket with nothing in it has no segment: it sits where the next one starts.
      const starts: number[] = []
      for (let i = keys.length - 1; i >= 0; i--) starts[i] = segments.get(keys[i]) ?? starts[i + 1] ?? nav.clientWidth
      const boxes = [...ul.querySelectorAll<HTMLElement>('[data-legend-box]')]
      const lefts = legendPositions(
        starts,
        boxes.map((b) => b.offsetWidth),
        ul.clientWidth
      )
      setLayout(lefts && { lefts, height: Math.max(...boxes.map((b) => b.offsetHeight)) })
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(ul)
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature])
  return { bar, legend, layout }
}

const customerCount = (n: number) => `${n} ${n === 1 ? 'customer' : 'customers'}`

// Ageing as one tall bar, sized by amount. Each segment opens Collections
// filtered to its age; its tooltip gives the amount and the customer count.
function Ageing({ data }: { data: Collections }) {
  const segments = ageingSegments(data)
  const total = segments.reduce((s, b) => s + b.amount, 0) || 1
  const { bar, legend, layout } = useLegendLayout(segments.map((b) => b.key))
  return (
    <section aria-labelledby="ageing" className="mb-10">
      <SectionTitle title={<span id="ageing">Ageing</span>} />
      <nav ref={bar} aria-label="Ageing" className="relative flex h-8 gap-0.5">
        {segments
          .filter((b) => b.amount > 0)
          .map((b) => (
            <Tooltip
              key={b.key}
              content={
                <span className="tabular">
                  {b.label} · {formatMoney(b.amount, data.currency)} · {customerCount(b.customers)}
                </span>
              }
            >
              <Link
                to={`/collections?age=${b.key}`}
                data-intro="segment"
                data-segment={b.key}
                aria-label={`${b.label}: ${formatMoney(b.amount, data.currency)}, ${customerCount(b.customers)}`}
                className="relative block h-full min-w-2 origin-left first:rounded-l-lg last:rounded-r-lg after:absolute after:inset-0 after:rounded-[inherit] after:bg-white/0 after:transition-colors after:duration-150 hover:after:bg-white/15 focus-visible:outline-offset-2"
                style={{ background: BUCKET_COLOR[b.key], width: `${(b.amount / total) * 100}%` }}
              />
            </Tooltip>
          ))}
      </nav>
      {/* From sm up, each legend item starts under its own segment; when they do not fit side by side, an even grid. */}
      <ul
        ref={legend}
        data-ageing-legend={layout ? 'aligned' : 'grid'}
        className={cn('mt-4 grid grid-cols-2 gap-x-6 gap-y-4', layout ? 'sm:relative sm:block sm:h-(--legend-h)' : 'sm:grid-cols-4')}
        style={layout ? ({ '--legend-h': `${layout.height}px` } as React.CSSProperties) : undefined}
      >
        {segments.map((b, i) => (
          <li
            key={b.key}
            className={cn('min-w-0', layout && 'sm:absolute sm:top-0 sm:left-(--left)')}
            style={layout ? ({ '--left': `${layout.lefts[i]}px` } as React.CSSProperties) : undefined}
          >
            <div data-legend-box className="w-max max-w-full">
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: BUCKET_COLOR[b.key] }} />
                {b.label}
              </span>
              <span className="tabular mt-1 block text-[15px] font-semibold tracking-[-0.01em]">{formatMoney(b.amount, data.currency)}</span>
              <span className="block text-xs text-muted-foreground">{customerCount(b.customers)}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function RemindButton({ customer }: { customer: Customer }) {
  const remind = useRemind()
  const { pending } = useUi()
  const reason = cannotRemind(customer)
  const busy = pending.has(customer.id)
  const done = reason === 'Already reminded today'
  // With no HubSpot contact there is nothing to remind on: say so in place of the button.
  if (!customer.contact) return <span className="w-[92px] shrink-0 text-center text-xs text-muted-foreground">Not in HubSpot</span>
  return (
    <Tooltip content={reason || withShortcut('Note a reminder on the HubSpot contact', 'remind')}>
      {/* A span keeps the tooltip on a disabled button. */}
      <span className="shrink-0">
        <Button size="sm" variant="outline" disabled={Boolean(reason) || busy} onClick={() => remind(customer)} className="w-[92px]">
          {busy ? <Loader2 className="animate-spin" /> : done ? <DrawnCheck customerId={customer.id} /> : <BellRing />}
          {done ? 'Reminded' : 'Remind'}
        </Button>
      </span>
    </Tooltip>
  )
}

// The customers to chase first, with each one's share of what is overdue.
function ChaseFirst({ data }: { data: Collections }) {
  const navigate = useNavigate()
  const rows = data.chaseFirst.map((id) => data.customers.find((c) => c.id === id)!).filter(Boolean)
  const overdue = data.summary.overdue || 1
  return (
    <section aria-labelledby="chase-first">
      <SectionTitle
        title={<span id="chase-first">Chase first</span>}
        aside={
          <Link to="/collections" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            All customers <ArrowRight className="size-3" />
          </Link>
        }
      />
      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={<PartyPopper />} title="Nobody is overdue." className="py-10">
            Every open invoice is still within its terms.
          </EmptyState>
        </Card>
      ) : (
        <ol className="-mx-2">
          {rows.map((c, i) => {
            const share = c.overdue / overdue
            return (
              <li key={c.id} data-intro="row" className="group flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-hover">
                <span className="tabular w-4 shrink-0 text-xs text-muted-foreground">{i + 1}</span>
                <Avatar name={c.name} className="size-7 text-[11px]" />
                <button
                  type="button"
                  onClick={() => navigate(`/collections?customer=${encodeURIComponent(c.id)}`)}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="block truncate text-[13px] font-medium">{c.name}</span>
                  <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 whitespace-nowrap">
                    <Amounts customer={c} home={data.currency} amount="overdue" className="text-xs font-medium sm:hidden" />
                    <DaysLabel days={c.daysOverdue} />
                    <span className="tabular hidden text-xs text-muted-foreground md:inline">· {Math.round(share * 100)}% of overdue</span>
                  </span>
                  {/* The customer's share of what is overdue, as a thin bar under the name. */}
                  <span aria-hidden className="mt-1.5 hidden h-0.5 w-full max-w-56 overflow-hidden rounded-full bg-hover md:block">
                    <motion.span
                      className="block h-full origin-left rounded-full bg-primary/70"
                      style={{ width: `${share * 100}%` }}
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 0.5, delay: 0.1 + 0.04 * i, ease }}
                    />
                  </span>
                </button>
                <Amounts customer={c} home={data.currency} amount="overdue" className="min-w-24 shrink-0 text-[13px] font-medium max-sm:hidden" />
                <RemindButton customer={c} />
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

function OverviewSkeleton() {
  return (
    <div aria-busy>
      <Skeleton className="mb-8 h-5 w-[min(520px,100%)]" />
      <Skeleton className="h-4 w-24" />
      <Skeleton className="mt-2 h-14 w-[min(360px,100%)]" />
      <Skeleton className="mt-12 h-8 w-full rounded-lg" />
      <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
      <div className="mt-10 space-y-3">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-11 w-full" />
        ))}
      </div>
    </div>
  )
}

export function Overview() {
  const collections = useCollections()
  const refresh = useRefreshCollections()
  const data = collections.data
  const { setActiveCustomerId } = useUi()
  const scope = React.useRef<HTMLDivElement>(null)
  useIntro(scope, Boolean(data?.customers.length))
  // On Overview, ⌘K's customer actions act on the first customer to chase.
  React.useEffect(() => {
    setActiveCustomerId(data?.chaseFirst[0] || null)
    return () => setActiveCustomerId(null)
  }, [data, setActiveCustomerId])
  return (
    <>
      <PageHeader title="Overview" actions={data && <RefreshButton refetch={refresh} fetching={collections.isFetching} />} />
      {collections.isPending ? (
        <OverviewSkeleton />
      ) : collections.isError ? (
        <Card>
          <LoadError error={collections.error} retry={refresh} what="your collections" />
        </Card>
      ) : data!.customers.length === 0 ? (
        <Card>
          <NothingOwed data={data!} />
        </Card>
      ) : (
        <div ref={scope}>
          <MissingHistoryNote data={data!} className="mb-4" />
          <Insight data={data!} />
          <Hero data={data!} />
          <Ageing data={data!} />
          <ChaseFirst data={data!} />
          <DataNotes data={data!} className="mt-10" />
        </div>
      )}
    </>
  )
}
