import { Link } from 'react-router'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { motion } from 'motion/react'
import { AlarmClock, ArrowRight, CircleDollarSign, PartyPopper, RefreshCw, Users } from 'lucide-react'
import { BUCKET_COLOR, DaysBadge } from '@/components/age'
import { PageHeader } from '@/components/shell'
import { CountUp, StatCard } from '@/components/stat-card'
import { DataNotes, EmptyState, LoadError, NothingOwed } from '@/components/states'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/misc'
import type { Collections } from '@/lib/api'
import { useCollections, useMediaQuery } from '@/lib/hooks'
import { formatMoney } from '../../shared/format.mjs'

// Short bucket names for narrow charts, where the full ones run into each other.
const SHORT_LABEL: Record<string, string> = { current: 'Not due', late_1_30: '1–30', late_31_60: '31–60', late_60_plus: '60+' }

// Axis ticks such as $950, $12K and $12M.
function compactMoney(value: number, currency: string) {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(value)
  } catch {
    return String(value)
  }
}

function AgeingChart({ data }: { data: Collections }) {
  const narrow = !useMediaQuery('(min-width: 640px)')
  const rows = data.ageing.map((b) => ({ ...b, fill: BUCKET_COLOR[b.key], tick: narrow ? SHORT_LABEL[b.key] : b.label }))
  // Room for the longest tick label, at about 7px a character.
  const top = Math.max(...rows.map((r) => r.amount))
  const axisWidth = Math.max(40, compactMoney(top, data.currency).length * 7 + 8)
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Ageing</CardTitle>
          <CardDescription>Open invoices by how late they are</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <div className="h-60 xl:h-[340px]" role="img" aria-label={rows.map((r) => `${r.label}: ${formatMoney(r.amount, data.currency)}`).join(', ')}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#eef0f3" />
              <XAxis dataKey="tick" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#5b6474' }} interval={0} />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={axisWidth}
                tick={{ fontSize: 12, fill: '#5b6474' }}
                tickFormatter={(v: number) => compactMoney(v, data.currency)}
              />
              <Tooltip
                cursor={{ fill: '#f1f3f6' }}
                content={({ active, payload }) =>
                  active && payload?.length ? (
                    <div className="rounded-md border bg-card px-3 py-2 text-sm shadow-lg">
                      <p className="font-medium">{payload[0].payload.label}</p>
                      <p className="tabular text-muted-foreground">
                        {formatMoney(payload[0].payload.amount, data.currency)} · {payload[0].payload.invoices}{' '}
                        {payload[0].payload.invoices === 1 ? 'invoice' : 'invoices'}
                      </p>
                    </div>
                  ) : null
                }
              />
              <Bar dataKey="amount" radius={[6, 6, 0, 0]} maxBarSize={72} animationDuration={700}>
                {rows.map((r) => (
                  <Cell key={r.key} fill={r.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  )
}

function ChaseFirst({ data }: { data: Collections }) {
  const rows = data.chaseFirst.map((id) => data.customers.find((c) => c.id === id)!).filter(Boolean)
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Chase first</CardTitle>
          <CardDescription>Ranked by overdue amount, with older debt counting more</CardDescription>
        </div>
      </CardHeader>
      {rows.length === 0 ? (
        <EmptyState icon={<PartyPopper />} title="Nobody is overdue." className="py-10">
          Every open invoice is still within its terms.
        </EmptyState>
      ) : (
        <ol className="px-2 pt-3 pb-2 sm:px-3">
          {rows.map((c, i) => (
            <motion.li key={c.id} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 * i }}>
              <Link
                to={`/collections?customer=${encodeURIComponent(c.id)}`}
                className="group flex items-center gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-secondary sm:px-3"
              >
                <span className="tabular inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-muted-foreground">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-sm font-medium break-words">{c.name}</span>
                  <span className="mt-0.5 block">
                    <DaysBadge days={c.daysOverdue} />
                  </span>
                </span>
                <span className="tabular text-right text-sm font-semibold">{formatMoney(c.overdue, c.currency)}</span>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                <span className="sr-only">View</span>
              </Link>
            </motion.li>
          ))}
        </ol>
      )}
    </Card>
  )
}

function OverviewSkeleton() {
  return (
    <div className="space-y-4 sm:space-y-6" aria-busy>
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Card key={i} className="p-6">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="mt-4 h-8 w-36" />
            <Skeleton className="mt-3 h-4 w-24" />
          </Card>
        ))}
      </div>
      <div className="grid gap-4 sm:gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card className="p-6">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="mt-6 h-56 w-full" />
        </Card>
        <Card className="space-y-4 p-6">
          <Skeleton className="h-5 w-28" />
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </Card>
      </div>
    </div>
  )
}

export function Overview() {
  const collections = useCollections()
  const data = collections.data
  return (
    <>
      <PageHeader
        title="Overview"
        description={data ? `Who owes ${data.business} money, and who to chase first.` : 'Who owes you money, and who to chase first.'}
        actions={
          data && (
            <Button variant="outline" onClick={() => collections.refetch()} disabled={collections.isFetching}>
              <RefreshCw className={collections.isFetching ? 'animate-spin' : ''} /> Refresh
            </Button>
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
        <div className="space-y-4 sm:space-y-6">
          {/* Phones: the three numbers in one compact card, so Chase first is near the top. */}
          <Card className="divide-y sm:hidden">
            {(
              [
                ['Total outstanding', data!.summary.outstanding, data!.currency],
                ['Overdue', data!.summary.overdue, data!.currency],
                ['Customers who owe you', data!.summary.customers, undefined],
              ] as const
            ).map(([label, value, currency]) => (
              <div key={label} className="flex items-baseline justify-between gap-3 px-4 py-3">
                <span className="text-sm text-muted-foreground">{label}</span>
                <span className="text-lg font-semibold">
                  <CountUp value={value} currency={currency} />
                </span>
              </div>
            ))}
          </Card>
          <div className="hidden gap-4 sm:grid sm:grid-cols-3">
            <StatCard label="Total outstanding" value={data!.summary.outstanding} currency={data!.currency} hint="Across all open invoices" accent="bg-brand-500" icon={<CircleDollarSign />} />
            <StatCard label="Overdue" value={data!.summary.overdue} currency={data!.currency} hint="Past the due date" accent="bg-rose-500" icon={<AlarmClock />} />
            <StatCard label="Customers who owe you" value={data!.summary.customers} hint="With an open balance" accent="bg-amber-500" icon={<Users />} />
          </div>
          <div className="grid gap-4 sm:gap-6 xl:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
            <AgeingChart data={data!} />
            {/* Below xl the cards stack: the main answer comes first. */}
            <div className="order-first xl:order-none">
              <ChaseFirst data={data!} />
            </div>
          </div>
          <DataNotes data={data!} />
        </div>
      )}
    </>
  )
}
