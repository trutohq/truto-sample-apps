import * as React from 'react'
import { useSearchParams } from 'react-router'
import { flexRender, getCoreRowModel, getFilteredRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState } from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ChevronRight, Info, PartyPopper, RefreshCw, Search, SearchX } from 'lucide-react'
import { DaysBadge } from '@/components/age'
import { PageHeader } from '@/components/shell'
import { EmptyState, LoadError } from '@/components/states'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input, Skeleton, Tooltip } from '@/components/ui/misc'
import type { Customer } from '@/lib/api'
import { useCollections } from '@/lib/hooks'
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

function matches(c: Customer, query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [c.name, c.company, c.email, c.contact?.name, c.contact?.email].some((v) => v?.toLowerCase().includes(q))
}

function LeftOutNote({ leftOut }: { leftOut: { email: string; customers: string[] }[] }) {
  const count = leftOut.reduce((n, g) => n + g.customers.length, 0)
  if (!count) return null
  return (
    <p className="mt-4 flex items-start gap-2 text-sm text-muted-foreground">
      <Info className="mt-0.5 size-4 shrink-0" />
      <span>
        {count} QuickBooks customers share an email, so Chasewell left them out ({leftOut.flatMap((g) => g.customers).join(', ')}).{' '}
        <Tooltip content="Chasewell matches people by email. When two QuickBooks customers use the same email, it can't tell which is which.">
          <button type="button" className="-my-3 inline-flex py-3 font-medium text-primary underline-offset-4 hover:underline">
            Why?
          </button>
        </Tooltip>
      </span>
    </p>
  )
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
  const data = collections.data
  const rows = React.useMemo(() => (data?.customers || []).filter((c) => matches(c, query)), [data, query])

  const table = useReactTable({
    data: rows,
    columns: COLUMNS,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  })

  const selectedId = params.get('customer')
  const selected = data?.customers.find((c) => c.id === selectedId) || null
  const open = (id: string) => setParams({ customer: id })
  const close = () => setParams({})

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
          <EmptyState icon={<PartyPopper />} title="No one owes you money.">
            Every invoice is paid.
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="relative mb-4 max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, company or email" aria-label="Search customers" className="pl-9" type="search" />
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
                          <span className="block truncate text-sm font-medium">{c.name}</span>
                          <span className="mt-1 flex flex-wrap items-center gap-2">
                            <DaysBadge days={c.daysOverdue} />
                            <span className="text-xs text-muted-foreground">
                              {c.openInvoices} {c.openInvoices === 1 ? 'invoice' : 'invoices'}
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
                  <table className="w-full table-fixed text-sm">
                    <colgroup>
                      <col className="w-[25%]" />
                      <col className="w-[19%]" />
                      <col className="w-[11%]" />
                      <col className="w-[9%]" />
                      <col className="w-[11%]" />
                      <col className="w-[13%]" />
                      <col className="w-[12%]" />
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
                                className={cn('px-4 py-2.5 text-xs font-medium whitespace-nowrap text-muted-foreground', right ? 'text-right' : 'text-left')}
                              >
                                <button
                                  type="button"
                                  onClick={header.column.getToggleSortingHandler()}
                                  className={cn('inline-flex items-center gap-1 hover:text-foreground', right && 'flex-row-reverse')}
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
                          className="cursor-pointer transition-colors hover:bg-brand-50/50 focus-visible:bg-brand-50/60 focus-visible:outline-none"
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
          <LeftOutNote leftOut={data!.leftOut} />
        </>
      )}
      <CustomerSheet customer={selected} business={data?.business || ''} onClose={close} />
    </>
  )
}
