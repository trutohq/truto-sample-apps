import * as React from 'react'
import { useSearchParams } from 'react-router'
import { flexRender, getCoreRowModel, getFilteredRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState } from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, RefreshCw, Search, SearchX } from 'lucide-react'
import { DaysBadge } from '@/components/age'
import { PageHeader } from '@/components/shell'
import { DataNotes, EmptyState, LoadError, NothingOwed } from '@/components/states'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input, Skeleton } from '@/components/ui/misc'
import type { Customer } from '@/lib/api'
import { useCollections, useMediaQuery } from '@/lib/hooks'
import { cn } from '@/lib/utils'
import { formatDate, formatMoney } from '../../shared/format.mjs'
import { CustomerSheet } from './CustomerSheet'

const COLUMNS: ColumnDef<Customer>[] = [
  {
    id: 'customer',
    header: 'Customer',
    accessorFn: (c) => c.name,
    cell: ({ row: { original: c } }) => (
      <span className="block min-w-0">
        <span className="block truncate font-medium">{c.name}</span>
        <span className="block truncate text-xs text-muted-foreground">{c.contact ? c.contact.name : 'Not in HubSpot'}</span>
      </span>
    ),
  },
  { id: 'company', header: 'Company', accessorFn: (c) => c.company || '', cell: ({ getValue }) => <span className="block truncate">{(getValue() as string) || '—'}</span> },
  { id: 'owed', header: 'Owed', accessorFn: (c) => c.owed, cell: ({ row: { original: c } }) => <span className="tabular font-semibold">{formatMoney(c.owed, c.currency)}</span>, meta: { right: true } },
  { id: 'open', header: 'Invoices', accessorFn: (c) => c.openInvoices, cell: ({ getValue }) => <span className="tabular">{getValue() as number}</span>, meta: { right: true } },
  { id: 'oldestDue', header: 'Oldest due', accessorFn: (c) => c.oldestDue || '', cell: ({ getValue }) => <span className="tabular whitespace-nowrap">{formatDate(getValue() as string)}</span> },
  { id: 'days', header: 'Days overdue', accessorFn: (c) => c.daysOverdue, cell: ({ getValue }) => <DaysBadge days={getValue() as number} /> },
  {
    id: 'lastReminder',
    header: 'Last reminder',
    accessorFn: (c) => c.lastReminder || '',
    cell: ({ getValue }) => <span className="whitespace-nowrap text-muted-foreground">{getValue() ? formatDate(getValue() as string) : 'Never'}</span>,
  },
]

// Column widths in pixels. "Days overdue" fits "118 days overdue" and "Last
// reminder" fits "30 Sept 2026". Company shows only on wide screens: the
// customer's panel shows it too.
const WIDTHS: Record<string, string> = { owed: '120px', open: '96px', oldestDue: '124px', days: '164px', lastReminder: '136px' }

// The phone list's sort choices.
const PHONE_SORTS = [
  { value: 'owed', label: 'Most owed', sort: { id: 'owed', desc: true } },
  { value: 'days', label: 'Most overdue', sort: { id: 'days', desc: true } },
  { value: 'lastReminder', label: 'Reminded longest ago', sort: { id: 'lastReminder', desc: false } },
  { value: 'customer', label: 'Name', sort: { id: 'customer', desc: false } },
]

function matches(c: Customer, query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [c.name, c.company, c.email, c.contact?.name, c.contact?.email].some((v) => v?.toLowerCase().includes(q))
}

function TableSkeleton() {
  return (
    <Card className="p-4 sm:p-6" aria-busy>
      {Array.from({ length: 7 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b py-3 last:border-0">
          <Skeleton className="h-9 flex-[2]" />
          <Skeleton className="hidden h-5 flex-1 md:block" />
          <Skeleton className="h-5 w-20" />
          <Skeleton className="hidden h-5 w-24 md:block" />
        </div>
      ))}
    </Card>
  )
}

export function Collections() {
  const collections = useCollections()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = React.useState('')
  const [sorting, setSorting] = React.useState<SortingState>([{ id: 'owed', desc: true }])
  const wide = useMediaQuery('(min-width: 1440px)')
  const data = collections.data
  const rows = React.useMemo(() => (data?.customers || []).filter((c) => matches(c, query)), [data, query])

  const table = useReactTable({
    data: rows,
    columns: COLUMNS,
    state: { sorting, columnVisibility: { company: wide } },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  })

  const selectedId = params.get('customer')
  const selected = data?.customers.find((c) => c.id === selectedId) || null
  const open = (id: string) => setParams({ customer: id })
  const close = () => setParams({})
  const phoneSort = PHONE_SORTS.find((s) => s.sort.id === sorting[0]?.id && s.sort.desc === sorting[0]?.desc)?.value || ''

  return (
    <>
      <PageHeader
        title="Collections"
        description="Everyone with an open balance in QuickBooks, matched to their HubSpot contact by email."
        actions={
          data && (
            <Button variant="outline" onClick={() => collections.refetch()} disabled={collections.isFetching}>
              <RefreshCw className={collections.isFetching ? 'animate-spin' : ''} /> Refresh
            </Button>
          )
        }
      />
      {collections.isPending ? (
        <TableSkeleton />
      ) : collections.isError ? (
        <Card>
          <LoadError error={collections.error} retry={() => collections.refetch()} what="your collections" />
        </Card>
      ) : data!.customers.length === 0 ? (
        <Card>
          <NothingOwed data={data!} />
        </Card>
      ) : (
        <>
          <div className="mb-4 flex items-center gap-2">
            <div className="relative max-w-sm min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, company or email" aria-label="Search customers" className="pl-9" type="search" />
            </div>
            {/* Phones have no column headers to click: sort from here. */}
            <label className="relative md:hidden">
              <span className="sr-only">Sort by</span>
              <ArrowUpDown className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <select
                value={phoneSort}
                onChange={(e) => setSorting([PHONE_SORTS.find((s) => s.value === e.target.value)!.sort])}
                className="h-10 w-[9.5rem] appearance-none rounded-md border bg-card pr-3 pl-9 text-sm shadow-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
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

          <Card className="overflow-hidden">
            {rows.length === 0 ? (
              <EmptyState icon={<SearchX />} title={`No customers match "${query.trim()}".`} />
            ) : (
              <>
                {/* Phones: one card per customer. */}
                <ul className="divide-y md:hidden">
                  {table.getRowModel().rows.map(({ original: c }) => (
                    <li key={c.id}>
                      <button type="button" onClick={() => open(c.id)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-secondary">
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium break-words">{c.name}</span>
                          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                            <DaysBadge days={c.daysOverdue} />
                            <span className="text-xs text-muted-foreground">
                              {c.openInvoices} {c.openInvoices === 1 ? 'invoice' : 'invoices'}
                              {c.lastReminder && ` · Reminded ${formatDate(c.lastReminder).replace(/ \d{4}$/, '')}`}
                            </span>
                          </span>
                        </span>
                        <span className="tabular text-sm font-semibold">{formatMoney(c.owed, c.currency)}</span>
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                      </button>
                    </li>
                  ))}
                </ul>

                {/* Wider screens: the sortable table. */}
                <div className="hidden overflow-x-auto md:block" data-lenis-prevent>
                  <table className="w-full min-w-[760px] table-fixed text-sm">
                    <colgroup>
                      {table.getVisibleLeafColumns().map((column) => (
                        <col key={column.id} style={{ width: WIDTHS[column.id] }} />
                      ))}
                    </colgroup>
                    <thead className="bg-secondary/60">
                      {table.getHeaderGroups().map((group) => (
                        <tr key={group.id}>
                          {group.headers.map((header) => {
                            const right = (header.column.columnDef.meta as { right?: boolean })?.right
                            const sorted = header.column.getIsSorted()
                            return (
                              <th
                                key={header.id}
                                aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'}
                                className="px-4 py-2.5 align-middle text-xs font-medium whitespace-nowrap text-muted-foreground"
                              >
                                <button
                                  type="button"
                                  onClick={header.column.getToggleSortingHandler()}
                                  className={cn('flex w-full items-center gap-1 leading-4 hover:text-foreground', right && 'flex-row-reverse')}
                                >
                                  {flexRender(header.column.columnDef.header, header.getContext())}
                                  {sorted === 'asc' ? <ArrowUp className="size-3.5" /> : sorted === 'desc' ? <ArrowDown className="size-3.5" /> : <span className="size-3.5" />}
                                </button>
                              </th>
                            )
                          })}
                        </tr>
                      ))}
                    </thead>
                    <tbody className="divide-y">
                      {table.getRowModel().rows.map((row) => (
                        <tr
                          key={row.id}
                          tabIndex={0}
                          onClick={() => open(row.original.id)}
                          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open(row.original.id))}
                          className="cursor-pointer transition-colors outline-none hover:bg-brand-50/50 focus-visible:bg-brand-50/60 focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand-600)]"
                        >
                          {row.getVisibleCells().map((cell) => (
                            <td key={cell.id} className={cn('px-4 py-3 align-middle', (cell.column.columnDef.meta as { right?: boolean })?.right && 'text-right')}>
                              {flexRender(cell.column.columnDef.cell, cell.getContext())}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>
          <DataNotes data={data!} className="mt-4" />
        </>
      )}
      <CustomerSheet customer={selected} business={data?.business || ''} onClose={close} />
    </>
  )
}
