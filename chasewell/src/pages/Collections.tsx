import * as React from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState } from '@tanstack/react-table'
import { AnimatePresence, motion } from 'motion/react'
import { toast } from 'sonner'
import { ArrowDown, ArrowUp, ArrowUpDown, BellRing, Check as CheckIcon, Copy, Loader2, Search, SearchX, X } from 'lucide-react'
import { AgeDot, bucketOfDays, DaysLabel } from '@/components/age'
import { Amounts } from '@/components/amounts'
import { Avatar } from '@/components/avatar'
import { DrawnCheck } from '@/components/drawn-check'
import { copyText } from '@/components/copy-button'
import { PageHeader, RefreshButton } from '@/components/shell'
import { DataNotes, EmptyState, LoadError, MissingHistoryNote, NothingOwed } from '@/components/states'
import { Button, Kbd } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Check, Chip, Input, Skeleton, Tooltip } from '@/components/ui/misc'
import { Dialog } from '@/components/ui/sheet'
import type { BucketKey, Customer } from '@/lib/api'
import { Flip, gsap, MOTION_OK } from '@/lib/gsap'
import { columnsFor } from '@/lib/columns'
import { useCollections, useMediaQuery, useRefreshCollections } from '@/lib/hooks'
import { cannotRemind, emailText, remindMany, remindedToday, useRemind, type BulkSummary } from '@/lib/remind'
import { useShortcut, withShortcut } from '@/lib/shortcuts'
import { useUi } from '@/lib/ui'
import { cn } from '@/lib/utils'
import { formatDate } from '../../shared/format.mjs'
import { CustomerSheet } from './CustomerSheet'

// ── Filters ────────────────────────────────────────────────────────────────

export interface Filters {
  buckets: BucketKey[]
  reminded: 'yes' | 'no' | null
  hubspot: 'yes' | 'no' | null
}
// Above this many rows, a new order shows at once instead of gliding.
export const FLIP_MAX_ROWS = 50
const NO_FILTERS: Filters = { buckets: [], reminded: null, hubspot: null }
const BUCKET_CHIPS: { key: BucketKey; label: string }[] = [
  { key: 'current', label: 'Not yet due' },
  { key: 'late_1_30', label: '1–30 days' },
  { key: 'late_31_60', label: '31–60 days' },
  { key: 'late_60_plus', label: '60+ days' },
]

// The filters for an age from the address; anything but a known bucket shows everyone.
export function filtersFromAge(age: string | null): Filters {
  const bucket = BUCKET_CHIPS.find((b) => b.key === age)
  return bucket ? { ...NO_FILTERS, buckets: [bucket.key] } : NO_FILTERS
}

export function matchesFilters(c: Customer, f: Filters, query: string) {
  if (f.buckets.length && !f.buckets.includes(bucketOfDays(c.daysOverdue))) return false
  if (f.reminded === 'yes' && !c.lastReminder) return false
  // A customer whose history could not be read may have been reminded: never "not reminded".
  if (f.reminded === 'no' && (c.lastReminder || c.historyUnavailable)) return false
  if (f.hubspot === 'yes' && !c.contact) return false
  if (f.hubspot === 'no' && c.contact) return false
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [c.name, c.company, c.email, c.contact?.name, c.contact?.email].some((v) => v?.toLowerCase().includes(q))
}

function FilterChips({ filters, setFilters }: { filters: Filters; setFilters: (f: Filters) => void }) {
  const any = filters.buckets.length > 0 || filters.reminded || filters.hubspot
  const toggleBucket = (key: BucketKey) =>
    setFilters({ ...filters, buckets: filters.buckets.includes(key) ? filters.buckets.filter((b) => b !== key) : [...filters.buckets, key] })
  const pick = (field: 'reminded' | 'hubspot', value: 'yes' | 'no') => setFilters({ ...filters, [field]: filters[field] === value ? null : value })
  return (
    // Chips scroll inside their own row on phones, never the page.
    <div
      className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] max-sm:[mask-image:linear-gradient(to_right,black_82%,transparent)] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
      role="group"
      aria-label="Filters"
    >
      {BUCKET_CHIPS.map((b) => (
        <Chip key={b.key} active={filters.buckets.includes(b.key)} onClick={() => toggleBucket(b.key)}>
          <AgeDot bucket={b.key} />
          {b.label}
        </Chip>
      ))}
      <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border-strong" />
      <Chip active={filters.reminded === 'yes'} onClick={() => pick('reminded', 'yes')}>
        Reminded
      </Chip>
      <Chip active={filters.reminded === 'no'} onClick={() => pick('reminded', 'no')}>
        Not reminded
      </Chip>
      <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border-strong" />
      <Chip active={filters.hubspot === 'yes'} onClick={() => pick('hubspot', 'yes')}>
        In HubSpot
      </Chip>
      <Chip active={filters.hubspot === 'no'} onClick={() => pick('hubspot', 'no')}>
        Not in HubSpot
      </Chip>
      {any && (
        <button
          type="button"
          onClick={() => setFilters(NO_FILTERS)}
          className="ml-1 inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:text-foreground"
        >
          <X className="size-3" /> Clear
        </button>
      )}
    </div>
  )
}

// ── Table ──────────────────────────────────────────────────────────────────

const COLUMNS: ColumnDef<Customer>[] = [
  {
    id: 'customer',
    header: 'Customer',
    accessorFn: (c) => c.name,
    cell: ({ row: { original: c } }) => (
      <span className="flex min-w-0 items-center gap-2.5">
        <Avatar name={c.name} />
        <span className="min-w-0">
          <span className="block truncate font-medium">{c.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{c.contact ? c.contact.name : 'Not in HubSpot'}</span>
        </span>
      </span>
    ),
  },
  {
    id: 'owed',
    header: 'Owed',
    accessorFn: (c) => c.owed,
    // Sorted by the home-currency value; each currency on its own line.
    cell: ({ row: { original: c }, table }) => <Amounts customer={c} home={(table.options.meta as { home: string | null } | undefined)?.home ?? null} className="font-medium" />,
    meta: { right: true },
  },
  {
    id: 'open',
    header: 'Invoices',
    accessorFn: (c) => c.openInvoices,
    cell: ({ getValue }) => <span className="tabular text-muted-foreground">{getValue() as number}</span>,
    meta: { right: true },
  },
  {
    id: 'oldestDue',
    header: 'Oldest due',
    accessorFn: (c) => c.oldestDue || '',
    cell: ({ getValue }) => <span className="tabular whitespace-nowrap text-muted-foreground">{formatDate(getValue() as string)}</span>,
  },
  { id: 'days', header: 'Days overdue', accessorFn: (c) => c.daysOverdue, cell: ({ getValue }) => <DaysLabel days={getValue() as number} /> },
  {
    id: 'lastReminder',
    header: 'Last reminder',
    accessorFn: (c) => c.lastReminder || '',
    cell: ({ row, getValue }) => (
      <span className="whitespace-nowrap text-muted-foreground">
        {row.original.historyUnavailable ? 'Unavailable' : getValue() ? formatDate(getValue() as string) : 'Never'}
      </span>
    ),
  },
]

// Column widths in pixels; the customer column takes the rest. The legal
// company name is in the customer's panel, not the table.
const WIDTHS: Record<string, string> = {
  select: '40px',
  owed: '112px',
  open: '84px',
  oldestDue: '116px',
  days: '148px',
  lastReminder: '124px',
  actions: '76px',
}

const PHONE_SORTS = [
  { value: 'owed', label: 'Most owed', sort: { id: 'owed', desc: true } },
  { value: 'days', label: 'Most overdue', sort: { id: 'days', desc: true } },
  { value: 'lastReminder', label: 'Reminded longest ago', sort: { id: 'lastReminder', desc: false } },
  { value: 'customer', label: 'Name', sort: { id: 'customer', desc: false } },
]

function TableSkeleton() {
  return (
    <div aria-busy>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b py-3">
          <Skeleton className="size-6" />
          <Skeleton className="h-4 flex-[2]" />
          <Skeleton className="hidden h-4 flex-1 md:block" />
          <Skeleton className="h-4 w-20" />
          <Skeleton className="hidden h-4 w-24 md:block" />
        </div>
      ))}
    </div>
  )
}

// Remind and Copy, shown on a row's hover or focus.
function RowActions({ customer, onCopy }: { customer: Customer; onCopy: () => void }) {
  const remind = useRemind()
  const { pending } = useUi()
  const reason = cannotRemind(customer)
  return (
    <span className="flex justify-end gap-0.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 group-data-[focused=true]:opacity-100">
      <Tooltip content={reason || withShortcut('Mark as reminded', 'remind')}>
        <span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Mark ${customer.name} as reminded`}
            disabled={Boolean(reason) || pending.has(customer.id)}
            onClick={(e) => {
              e.stopPropagation()
              remind(customer)
            }}
          >
            {pending.has(customer.id) ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : remindedToday(customer) ? (
              <DrawnCheck customerId={customer.id} className="size-3.5" />
            ) : (
              <BellRing className="size-3.5" />
            )}
          </Button>
        </span>
      </Tooltip>
      <Tooltip content={withShortcut('Copy the reminder email', 'copy')}>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Copy the reminder email for ${customer.name}`}
          onClick={(e) => {
            e.stopPropagation()
            onCopy()
          }}
        >
          <Copy className="size-3.5" />
        </Button>
      </Tooltip>
    </span>
  )
}

// ── Bulk remind ────────────────────────────────────────────────────────────

function BulkBar({
  selected,
  clear,
  onDone,
  onRunning,
}: {
  selected: Customer[]
  clear: () => void
  onDone: (summary: BulkSummary) => void
  // The page keeps the selection fixed while a run is in progress.
  onRunning: (running: boolean) => void
}) {
  const remind = useRemind()
  const [progress, setProgress] = React.useState<{ done: number; total: number } | null>(null)
  async function run() {
    onRunning(true)
    try {
      const summary = await remindMany(
        selected,
        (c) => remind(c, { quiet: true }),
        (done, total) => setProgress({ done, total }),
      )
      clear()
      onDone(summary)
    } finally {
      setProgress(null)
      onRunning(false)
    }
  }
  return (
    <AnimatePresence>
      {selected.length > 0 && (
        <motion.div
          initial={{ y: 16, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 16, opacity: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="fixed bottom-4 left-1/2 z-40 flex w-[calc(100%-24px)] max-w-md -translate-x-1/2 items-center gap-3 rounded-xl border bg-popover py-2 pr-2 pl-4 shadow-pop lg:ml-[116px]"
          role="region"
          aria-label="Selected customers"
        >
          {progress ? (
            <div className="min-w-0 flex-1" aria-live="polite">
              <p className="text-[13px]">
                Reminding {Math.min(progress.done + 1, progress.total)} of {progress.total}…
              </p>
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-hover">
                <motion.div
                  className="h-full rounded-full bg-primary"
                  animate={{ width: `${(progress.done / Math.max(progress.total, 1)) * 100}%` }}
                  transition={{ duration: 0.2 }}
                />
              </div>
            </div>
          ) : (
            <p className="flex-1 text-[13px]">
              <span className="tabular font-medium">{selected.length}</span> selected
            </p>
          )}
          <Button onClick={run} disabled={Boolean(progress)}>
            {progress ? <Loader2 className="animate-spin" /> : <BellRing />}
            Remind selected
          </Button>
          <Tooltip content="Clear the selection · Esc">
            <Button variant="ghost" size="icon" aria-label="Clear the selection" onClick={clear} disabled={Boolean(progress)}>
              <X className="size-4" />
            </Button>
          </Tooltip>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function BulkSummaryDialog({ summary, onClose }: { summary: BulkSummary | null; onClose: () => void }) {
  const s = summary
  return (
    <Dialog
      open={Boolean(s)}
      onOpenChange={(open) => !open && onClose()}
      title="Reminders noted"
      description={s && `${s.reminded.length} noted in HubSpot, ${s.skipped.length} skipped, ${s.failed.length} failed.`}
    >
      {s && (
        <ul className="space-y-1 text-[13px]">
          {s.reminded.map((c) => (
            <li key={c.id} className="flex items-center gap-2">
              <CheckIcon className="size-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              <span className="text-xs text-muted-foreground">Noted in HubSpot</span>
            </li>
          ))}
          {s.skipped.map(({ customer, reason }) => (
            <li key={customer.id} className="flex items-center gap-2">
              <span className="inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground">–</span>
              <span className="min-w-0 flex-1 truncate">{customer.name}</span>
              <span className="text-xs text-muted-foreground">Skipped: {reason}</span>
            </li>
          ))}
          {s.failed.map(({ customer, message }) => (
            <li key={customer.id} className="flex items-start gap-2">
              <X className="mt-0.5 size-4 shrink-0 text-destructive" />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{customer.name}</span>
                <span className="block text-xs break-words text-destructive">Failed: {message}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  )
}

// ── Page ───────────────────────────────────────────────────────────────────

export function Collections() {
  const collections = useCollections()
  const refresh = useRefreshCollections()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = React.useState('')
  // Overview's ageing bar links here with ?age=<bucket>: that chip starts on.
  const [filters, setFilters] = React.useState<Filters>(() => filtersFromAge(params.get('age')))
  const [sorting, setSorting] = React.useState<SortingState>([{ id: 'owed', desc: true }])
  const [focused, setFocused] = React.useState<string | null>(null)
  const [selection, setSelection] = React.useState<Set<string>>(new Set())
  const [summary, setSummary] = React.useState<BulkSummary | null>(null)
  // While Remind selected runs, the selection stays as it was when it started.
  const [bulkRunning, setBulkRunning] = React.useState(false)
  const searchRef = React.useRef<HTMLInputElement>(null)
  const phone = !useMediaQuery('(min-width: 768px)')
  const remind = useRemind()
  const { setActiveCustomerId, toneFor } = useUi()
  const data = collections.data
  // The search box shows each letter at once; the list catches up when it can,
  // so typing stays quick with thousands of customers.
  const deferredQuery = React.useDeferredValue(query)
  const rows = React.useMemo(
    () => (data?.customers || []).filter((c) => matchesFilters(c, filters, deferredQuery)),
    [data, filters, deferredQuery],
  )

  // The table's own width decides which optional columns show (see columnsFor).
  const [tableWidth, setTableWidth] = React.useState<number | null>(null)
  const measure = React.useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    setTableWidth(el.clientWidth || null)
    const observer = new ResizeObserver(([entry]) => setTableWidth(Math.round(entry.contentRect.width) || null))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const columnVisibility = columnsFor(tableWidth, window.innerWidth)

  const table = useReactTable({
    data: rows,
    columns: COLUMNS,
    meta: { home: data?.currency ?? null },
    state: { sorting, columnVisibility },
    onSortingChange: setSorting,
    getRowId: (c) => c.id,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })
  const ordered = table.getRowModel().rows.map((r) => r.original)

  // Rows glide to their new place (GSAP Flip) when the order changes: a sort,
  // a filter, or a reminder that moves a row. The positions are read while
  // the page still shows the old order, then played from after the change.
  const listRef = React.useRef<HTMLDivElement>(null)
  const orderKey = ordered.map((c) => c.id).join(',')
  const lastOrder = React.useRef(orderKey)
  const flipState = React.useRef<Flip.FlipState | null>(null)
  // With many rows the glide costs more than it shows: they move at once.
  if (
    orderKey !== lastOrder.current &&
    listRef.current &&
    ordered.length <= FLIP_MAX_ROWS &&
    window.matchMedia(MOTION_OK).matches
  ) {
    flipState.current = Flip.getState(listRef.current.querySelectorAll('[data-row]'))
  }
  React.useLayoutEffect(() => {
    lastOrder.current = orderKey
    const state = flipState.current
    flipState.current = null
    if (!state || !listRef.current) return
    Flip.from(state, {
      targets: listRef.current.querySelectorAll('[data-row]'),
      duration: 0.35,
      ease: 'power2.out',
      onEnter: (els) => gsap.fromTo(els, { opacity: 0 }, { opacity: 1, duration: 0.2 }),
    })
  }, [orderKey])

  const selectedId = params.get('customer')
  const selected = data?.customers.find((c) => c.id === selectedId) || null
  // Opening a customer from the list adds one step to the browser's history,
  // so Back closes the panel. Moving to the next customer with J or K
  // replaces that step, and closing goes back over it: Back never reopens a
  // panel you closed, nor walks through every customer you passed.
  const navigate = useNavigate()
  const openedHere = React.useRef(false)
  React.useEffect(() => {
    if (!selectedId) openedHere.current = false
  }, [selectedId])
  const open = React.useCallback(
    (id: string) => {
      const replace = Boolean(selectedId)
      if (!replace) openedHere.current = true
      setParams({ customer: id }, { replace })
    },
    [setParams, selectedId],
  )
  const close = () => {
    if (openedHere.current) {
      openedHere.current = false
      navigate(-1)
    } else setParams({}, { replace: true })
  }
  const active = selected || ordered.find((c) => c.id === focused) || null
  const selectedCustomers = ordered.filter((c) => selection.has(c.id))
  const phoneSort = PHONE_SORTS.find((s) => s.sort.id === sorting[0]?.id && s.sort.desc === sorting[0]?.desc)?.value || ''

  React.useEffect(() => {
    setActiveCustomerId(active?.id || null)
  }, [active, setActiveCustomerId])
  React.useEffect(() => () => setActiveCustomerId(null), [setActiveCustomerId])
  // Keep the keyboard's row on screen.
  React.useEffect(() => {
    if (focused) document.querySelector(`[data-row="${CSS.escape(focused)}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }, [focused])

  const toggle = (id: string) =>
    !bulkRunning &&
    setSelection((old) => {
      const next = new Set(old)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const copy = (c: Customer) =>
    copyText(emailText(c, data!.business, toneFor[c.id])).then(
      () => toast.success('Reminder email copied', { description: c.name }),
      () => toast.error("Couldn't copy the email", { description: 'The browser did not allow it.' }),
    )

  // J and K move through the rows (and the open panel follows), Enter opens,
  // X selects, R marks as reminded, C copies the email, / searches.
  const move = (step: number) => {
    if (!ordered.length) return
    const from = ordered.findIndex((c) => c.id === (selected?.id || focused))
    const next = ordered[from === -1 ? (step > 0 ? 0 : ordered.length - 1) : Math.min(Math.max(from + step, 0), ordered.length - 1)]
    setFocused(next.id)
    if (selected) open(next.id)
  }
  const ready = Boolean(data && !summary)
  useShortcut('j', () => move(1), { enabled: ready })
  useShortcut('ArrowDown', () => move(1), { enabled: ready && !selected })
  useShortcut('k', () => move(-1), { enabled: ready })
  useShortcut('ArrowUp', () => move(-1), { enabled: ready && !selected })
  useShortcut('Enter', () => focused && open(focused), { enabled: ready && !selected && Boolean(focused) })
  useShortcut('x', () => active && toggle(active.id), { enabled: ready && !bulkRunning })
  useShortcut('r', () => active && !cannotRemind(active) && remind(active), { enabled: ready })
  useShortcut('c', () => active && copy(active), { enabled: ready })
  useShortcut('/', () => searchRef.current?.focus(), { enabled: ready })
  useShortcut('Escape', () => setSelection(new Set()), { enabled: ready && !selected && selection.size > 0 && !bulkRunning })

  const allSelected = ordered.length > 0 && ordered.every((c) => selection.has(c.id))

  return (
    <>
      <PageHeader title="Collections" actions={data && <RefreshButton refetch={refresh} fetching={collections.isFetching} />} />
      {collections.isPending ? (
        <TableSkeleton />
      ) : collections.isError ? (
        <Card>
          <LoadError error={collections.error} retry={refresh} what="your collections" />
        </Card>
      ) : data!.customers.length === 0 ? (
        <Card>
          <NothingOwed data={data!} />
        </Card>
      ) : (
        <>
          <MissingHistoryNote data={data!} className="mb-3" />
          <div className="mb-3 flex items-center gap-2">
            <div className="relative max-w-xs min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && (setQuery(''), e.currentTarget.blur())}
                placeholder={phone ? 'Search' : 'Search name, company or email'}
                aria-label="Search customers"
                className="pr-8 pl-8"
                type="search"
              />
              <Kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 max-md:hidden">/</Kbd>
            </div>
            {/* Phones have no column headers to click: sort from here. */}
            <label className="relative md:hidden">
              <span className="sr-only">Sort by</span>
              <ArrowUpDown className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <select
                value={phoneSort}
                onChange={(e) => setSorting([PHONE_SORTS.find((s) => s.value === e.target.value)!.sort])}
                className="h-10 w-[9.5rem] appearance-none rounded-md border border-border-strong bg-card pr-3 pl-8 text-[13px] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {!phoneSort && <option value="">Sorted</option>}
                {PHONE_SORTS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mb-4">
            <FilterChips filters={filters} setFilters={setFilters} />
          </div>

          {rows.length === 0 ? (
            <Card>
              <EmptyState
                icon={<SearchX />}
                title={query.trim() ? `No customers match "${query.trim()}".` : 'No customers match these filters.'}
                action={
                  <Button
                    variant="outline"
                    onClick={() => {
                      setFilters(NO_FILTERS)
                      setQuery('')
                    }}
                  >
                    Clear filters
                  </Button>
                }
              >
                Try fewer filters, or search by name, company or email.
              </EmptyState>
            </Card>
          ) : (
            <div ref={listRef}>
              {phone ? (
                // Phones: one row per customer.
                <ul className="-mx-4 border-y">
                  {ordered.map((c) => (
                    <li
                      key={c.id}
                      data-row={c.id}
                      data-flip-id={c.id}
                      className={cn('flex items-center border-b last:border-0', selection.has(c.id) && 'bg-accent/60')}
                    >
                      <label className="flex h-14 w-12 shrink-0 items-center justify-center">
                        <Check label={`Select ${c.name}`} checked={selection.has(c.id)} onChange={() => toggle(c.id)} disabled={bulkRunning} />
                      </label>
                      <button
                        type="button"
                        onClick={() => open(c.id)}
                        className={cn('flex min-w-0 flex-1 items-center gap-3 py-3 pr-4 text-left active:bg-hover', focused === c.id && 'bg-hover')}
                      >
                        <Avatar name={c.name} className="size-8 text-[11px]" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium">{c.name}</span>
                          {/* Age, then the reminder state, each on its own line on every row. */}
                          <DaysLabel days={c.daysOverdue} className="mt-0.5 flex" />
                          <span className="block text-xs text-muted-foreground">
                            {!c.contact
                              ? 'Not in HubSpot'
                              : c.historyUnavailable
                                ? 'Reminder history unavailable'
                                : c.lastReminder
                                  ? `Reminded ${formatDate(c.lastReminder).replace(/ \d{4}$/, '')}`
                                  : 'Never reminded'}
                          </span>
                        </span>
                        <Amounts customer={c} home={data?.currency ?? null} className="text-[13px] font-medium" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div ref={measure} className="-mx-2 overflow-x-auto" role="region" aria-label="Customers">
                  <table className="w-full table-fixed text-[13px]">
                    <colgroup>
                      <col style={{ width: WIDTHS.select }} />
                      {table.getVisibleLeafColumns().map((column) => (
                        <col key={column.id} style={{ width: WIDTHS[column.id] }} />
                      ))}
                      <col style={{ width: WIDTHS.actions }} />
                    </colgroup>
                    <thead>
                      {table.getHeaderGroups().map((group) => (
                        <tr key={group.id} className="border-b">
                          <th className="px-2 py-2 align-middle">
                            <Check
                              label="Select every customer shown"
                              checked={allSelected}
                              disabled={bulkRunning}
                              onChange={(on) => setSelection(on ? new Set(ordered.map((c) => c.id)) : new Set())}
                            />
                          </th>
                          {group.headers.map((header) => {
                            const right = (header.column.columnDef.meta as { right?: boolean })?.right
                            const sorted = header.column.getIsSorted()
                            return (
                              <th
                                key={header.id}
                                aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'}
                                className="px-2 py-2 align-middle text-xs font-medium whitespace-nowrap text-muted-foreground"
                              >
                                <button
                                  type="button"
                                  onClick={header.column.getToggleSortingHandler()}
                                  className={cn('flex w-full items-center gap-1 leading-4 hover:text-foreground', right && 'flex-row-reverse')}
                                >
                                  {flexRender(header.column.columnDef.header, header.getContext())}
                                  {sorted === 'asc' ? (
                                    <ArrowUp className="size-3" />
                                  ) : sorted === 'desc' ? (
                                    <ArrowDown className="size-3" />
                                  ) : (
                                    <span className="size-3" />
                                  )}
                                </button>
                              </th>
                            )
                          })}
                          <th>
                            <span className="sr-only">Actions</span>
                          </th>
                        </tr>
                      ))}
                    </thead>
                    <tbody>
                      {table.getRowModel().rows.map((row) => {
                        const c = row.original
                        const isFocused = focused === c.id
                        return (
                          <tr
                            key={row.id}
                            data-row={c.id}
                            data-flip-id={c.id}
                            data-focused={isFocused}
                            aria-selected={selection.has(c.id)}
                            tabIndex={0}
                            onClick={() => {
                              setFocused(c.id)
                              open(c.id)
                            }}
                            onFocus={() => setFocused(c.id)}
                            onKeyDown={(e) => e.key === ' ' && (e.preventDefault(), open(c.id))}
                            className={cn(
                              // Hover: a half-strength accent edge. Keyboard focus (J/K): the full edge and a soft lift.
                              'group cursor-default border-b outline-none transition-[background-color,box-shadow] duration-100 hover:bg-hover hover:shadow-[inset_2px_0_0_color-mix(in_srgb,var(--primary)_50%,transparent)]',
                              isFocused && 'bg-hover shadow-[inset_2px_0_0_var(--primary),0_4px_12px_-6px_rgba(0,0,0,0.35)] hover:shadow-[inset_2px_0_0_var(--primary),0_4px_12px_-6px_rgba(0,0,0,0.35)]',
                              selection.has(c.id) && 'bg-accent/60',
                            )}
                          >
                            <td className="px-2 py-2 align-middle">
                              <Check label={`Select ${c.name}`} checked={selection.has(c.id)} onChange={() => toggle(c.id)} disabled={bulkRunning} />
                            </td>
                            {row.getVisibleCells().map((cell) => (
                              <td
                                key={cell.id}
                                className={cn('px-2 py-2 align-middle', (cell.column.columnDef.meta as { right?: boolean })?.right && 'text-right')}
                              >
                                {flexRender(cell.column.columnDef.cell, cell.getContext())}
                              </td>
                            ))}
                            <td className="px-2 py-2 align-middle">
                              <RowActions customer={c} onCopy={() => copy(c)} />
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
          <DataNotes data={data!} className="mt-6" />
        </>
      )}
      <BulkBar selected={selectedCustomers} clear={() => setSelection(new Set())} onDone={setSummary} onRunning={setBulkRunning} />
      <BulkSummaryDialog summary={summary} onClose={() => setSummary(null)} />
      <CustomerSheet customer={selected} business={data?.business || ''} onClose={close} />
    </>
  )
}
