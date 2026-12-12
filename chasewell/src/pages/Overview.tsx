import * as React from 'react'
import { Link, useNavigate } from 'react-router'
import { motion } from 'motion/react'
import { ArrowRight, BellRing, Loader2, PartyPopper, RefreshCw, Sparkle } from 'lucide-react'
import { BUCKET_COLOR, DaysLabel } from '@/components/age'
import { Avatar } from '@/components/avatar'
import { DrawnCheck } from '@/components/drawn-check'
import { PageHeader } from '@/components/shell'
import { DataNotes, EmptyState, LoadError, NothingOwed } from '@/components/states'
import { Button } from '@/components/ui/button'
import { Card, SectionTitle } from '@/components/ui/card'
import { Skeleton, Tooltip } from '@/components/ui/misc'
import type { Collections, Customer } from '@/lib/api'
import { gsap, SplitText, useGSAP, whenMotionAllowed } from '@/lib/gsap'
import { useCollections } from '@/lib/hooks'
import { cannotRemind, useRemind } from '@/lib/remind'
import { withShortcut } from '@/lib/shortcuts'
import { useUi } from '@/lib/ui'
import { formatMoney } from '../../shared/format.mjs'
import { insightOf } from '../../shared/insight.mjs'

const ease = [0.16, 1, 0.3, 1] as const

const formatValue = (value: number, currency?: string) => (currency ? formatMoney(value, currency) : Math.round(value).toLocaleString('en-US'))

// A number the intro counts up. Its text is set here, not by React's
// children, so the intro can write to it and a new value always wins.
function Counter({ value, currency }: { value: number; currency?: string }) {
  const ref = React.useRef<HTMLSpanElement>(null)
  React.useLayoutEffect(() => {
    if (ref.current) ref.current.textContent = formatValue(value, currency)
  }, [value, currency])
  return <span ref={ref} data-count={value} data-currency={currency || ''} className="tabular" />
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
          const currency = el.dataset.currency || undefined
          const n = { v: 0 }
          tl.to(n, { v: target, duration: 0.8, ease: 'expo.out', onUpdate: () => void (el.textContent = formatValue(n.v, currency)), onComplete: () => void (el.textContent = formatValue(target, currency)) }, 0.05)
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
        </span>{' '}
        <Link to={`/collections?customer=${encodeURIComponent(insight.customerId)}`} className="font-medium whitespace-nowrap text-primary hover:underline">
          Open
        </Link>
      </span>
    </p>
  )
}

// The hero: what Northwind Dental is owed, then the overdue share and the customer count.
function Hero({ data }: { data: Collections }) {
  const { outstanding, overdue, customers } = data.summary
  return (
    <section className="mb-10 grid gap-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
      <div className="relative">
        <span aria-hidden className="pointer-events-none absolute -top-10 -left-10 h-40 w-72 rounded-full bg-[radial-gradient(closest-side,var(--glow),transparent)] blur-xl" />
        <p className="relative text-[13px] text-muted-foreground">Outstanding</p>
        <p className="relative mt-1 text-[40px] leading-[1.05] font-semibold tracking-[-0.03em] sm:text-[56px]">
          <Counter value={outstanding} currency={data.currency} />
        </p>
      </div>
      <dl className="flex gap-8 sm:gap-10">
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
    </section>
  )
}

// Ageing as one strip, sized by amount, then a row per bucket.
function Ageing({ data }: { data: Collections }) {
  const total = data.ageing.reduce((s, b) => s + b.amount, 0) || 1
  return (
    <section aria-labelledby="ageing">
      <SectionTitle title={<span id="ageing">Ageing</span>} />
      <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={data.ageing.map((b) => `${b.label}: ${formatMoney(b.amount, data.currency)}`).join(', ')}>
        {data.ageing
          .filter((b) => b.amount > 0)
          .map((b) => (
            <span
              key={b.key}
              data-intro="segment"
              className="h-full origin-left first:rounded-l-full last:rounded-r-full"
              style={{ background: BUCKET_COLOR[b.key], width: `${(b.amount / total) * 100}%` }}
            />
          ))}
      </div>
      <ul className="mt-4">
        {data.ageing.map((b) => (
          <li key={b.key} className="flex h-10 items-center gap-3 border-b text-[13px] last:border-0">
            <span aria-hidden className="size-2 rounded-full" style={{ background: BUCKET_COLOR[b.key] }} />
            <span className="flex-1">{b.label}</span>
            <span className="text-xs text-muted-foreground">
              {b.invoices} {b.invoices === 1 ? 'invoice' : 'invoices'}
            </span>
            <span className="tabular w-28 text-right font-medium">{formatMoney(b.amount, data.currency)}</span>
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
                  <span className="mt-0.5 flex items-center gap-2">
                    <span className="tabular text-xs font-medium sm:hidden">{formatMoney(c.overdue, c.currency)}</span>
                    <DaysLabel days={c.daysOverdue} />
                  </span>
                </button>
                <div className="hidden w-36 shrink-0 md:block" aria-label={`${Math.round(share * 100)}% of what's overdue`}>
                  <div className="h-1 overflow-hidden rounded-full bg-hover">
                    <motion.div
                      className="h-full origin-left rounded-full bg-primary/70"
                      style={{ width: `${share * 100}%` }}
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 0.5, delay: 0.1 + 0.04 * i, ease }}
                    />
                  </div>
                  <p className="tabular mt-1 text-xs text-muted-foreground">{Math.round(share * 100)}% of overdue</p>
                </div>
                <span className="tabular hidden w-24 shrink-0 text-right text-[13px] font-medium sm:block">{formatMoney(c.overdue, c.currency)}</span>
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
      <div className="mt-12 grid gap-10 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </div>
        <div className="space-y-3">
          <Skeleton className="h-2.5 w-full rounded-full" />
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      </div>
    </div>
  )
}

export function Overview() {
  const collections = useCollections()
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
      <PageHeader
        title="Overview"
        description={data ? `Who owes ${data.business} money, and who to chase first.` : 'Who owes you money, and who to chase first.'}
        actions={
          data && (
            <Tooltip content="Read HubSpot and QuickBooks again">
              <Button variant="ghost" onClick={() => collections.refetch()} disabled={collections.isFetching}>
                <RefreshCw className={collections.isFetching ? 'animate-spin' : ''} /> Refresh
              </Button>
            </Tooltip>
          )
        }
      />
      {collections.isPending ? (
        <OverviewSkeleton />
      ) : collections.isError ? (
        <Card>
          <LoadError error={collections.error} retry={() => collections.refetch()} what="your collections" />
        </Card>
      ) : data!.customers.length === 0 ? (
        <Card>
          <NothingOwed data={data!} />
        </Card>
      ) : (
        <div ref={scope}>
          <Insight data={data!} />
          <Hero data={data!} />
          <div className="grid gap-10 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] xl:gap-12">
            <ChaseFirst data={data!} />
            <Ageing data={data!} />
          </div>
          <DataNotes data={data!} className="mt-10" />
        </div>
      )}
    </>
  )
}
