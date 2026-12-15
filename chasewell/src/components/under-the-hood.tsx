import * as React from 'react'
import { useLocation } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronRight, CodeXml, KeyRound, RotateCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/misc'
import type { ApiRequestRecord, TrutoCall } from '@/lib/api'
import { gsap, useGSAP, whenMotionAllowed } from '@/lib/gsap'
import { useUnderTheHood } from '@/lib/hooks'
import { pageOf } from '@/lib/nav'
import { useShortcut, withShortcut } from '@/lib/shortcuts'
import { useUi } from '@/lib/ui'
import { cn } from '@/lib/utils'

// A second guard behind the server's redaction: any value that looks like a
// Truto token, an MCP URL or a bearer header is hidden before it renders.
const SECRET = /trtmcp_|trtlnk_|https?:\/\/[^\s"']*\/mcp\/[^\s"'/]+|bearer\s+\S/i
export function hideSecrets(value: unknown): unknown {
  if (typeof value === 'string') return SECRET.test(value) ? 'hidden' : value
  if (Array.isArray(value)) return value.map(hideSecrets)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, hideSecrets(v)]))
  return value
}

// For each /api route of the page, its newest request: also when the page's
// data came from the cache, so Collections opened after Overview still shows
// the calls that loaded it.
export function requestsForPage(requests: ApiRequestRecord[], pathname: string) {
  const { routes } = pageOf(pathname)
  return routes.flatMap((route) => {
    const newest = requests.find((r) => r.route === route)
    return newest ? [newest] : []
  })
}

function queryText(query: Record<string, unknown>) {
  const entries = Object.entries(query).filter(([k]) => k !== 'integrated_account_id')
  return entries.length ? `?${entries.map(([k, v]) => `${k}=${String(v)}`).join('&')}` : ''
}

const shortId = (id: string) => (id.length > 10 ? `${id.slice(0, 8)}…` : id)

function since(at: string) {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 1000))
  return s < 5 ? 'just now' : s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`
}

function CallRow({ call, maxMs }: { call: TrutoCall; maxMs: number }) {
  const [open, setOpen] = React.useState(false)
  const safe = hideSecrets(call) as TrutoCall
  return (
    <li data-call className="border-b border-border/60 last:border-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="grid w-full grid-cols-[14px_44px_minmax(0,1fr)] items-center gap-x-2 gap-y-0.5 px-3 py-1.5 text-left font-mono text-xs hover:bg-hover sm:grid-cols-[14px_52px_minmax(0,1fr)_150px_56px_96px_60px]"
      >
        <ChevronRight className={cn('size-3.5 text-muted-foreground transition-transform duration-150', open && 'rotate-90')} />
        <span className={cn('font-semibold', safe.method === 'GET' ? 'text-muted-foreground' : 'text-primary')}>{safe.method}</span>
        <span className="truncate">
          {safe.path}
          <span className="text-muted-foreground">{queryText(safe.query)}</span>
          {safe.retry && <span className="ml-2 rounded bg-secondary px-1 font-sans text-[11px] text-muted-foreground">retry {safe.attempt - 1}</span>}
        </span>
        <span className="hidden truncate font-sans text-muted-foreground sm:block">
          {safe.account ? `${safe.account.app || 'Account'} · ${shortId(safe.account.id)}` : 'Truto'}
        </span>
        <span className={cn('hidden text-right sm:block', safe.ok ? 'text-muted-foreground' : 'text-destructive')}>{safe.status}</span>
        {/* The call's time against the slowest call of its request. */}
        <span aria-hidden className="relative hidden h-1 rounded-full bg-hover sm:block">
          <span
            data-bar
            className={cn('absolute inset-y-0 left-0 rounded-full', safe.ok ? 'bg-primary/70' : 'bg-destructive/80')}
            style={{ width: `${Math.max(4, (safe.ms / Math.max(maxMs, 1)) * 100)}%` }}
          />
        </span>
        <span className="tabular hidden text-right text-muted-foreground sm:block">{safe.ms} ms</span>
        {/* Phones: a second line with the app, the status and the time. */}
        <span className="col-start-3 truncate font-sans text-muted-foreground sm:hidden">
          {safe.account?.app || (safe.account ? 'Account' : 'Truto')} · <span className={safe.ok ? '' : 'text-destructive'}>{safe.status}</span> · {safe.ms} ms
        </span>
      </button>
      {open && (
        <div className="space-y-1.5 px-3 pb-3 pl-[30px] text-xs">
          {safe.records !== undefined && (
            <p className="font-sans text-muted-foreground">
              {safe.records} {safe.records === 1 ? 'record' : 'records'} on this page{safe.more ? ', more on the next' : ''}
              {safe.idempotent ? ' · sent with an idempotency key' : ''}
            </p>
          )}
          {safe.records === undefined && safe.idempotent && <p className="font-sans text-muted-foreground">Sent with an idempotency key</p>}
          <p className="font-sans text-muted-foreground">Sample of the answer</p>
          <pre className="max-h-56 overflow-auto rounded-md border bg-background p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all">
            {JSON.stringify(safe.sample, null, 2)}
          </pre>
        </div>
      )}
    </li>
  )
}

// The developer drawer: the Truto calls behind the screen you are on.
export function UnderTheHood() {
  const { hoodOpen, setHoodOpen } = useUi()
  const { pathname } = useLocation()
  const query = useUnderTheHood(hoodOpen)
  useShortcut('Escape', () => setHoodOpen(false), { enabled: hoodOpen })
  const requests = requestsForPage(query.data?.requests || [], pathname)
  const calls = requests.flatMap((r) => r.calls)
  const accounts = new Set(calls.flatMap((c) => (c.account ? [c.account.id] : [])))
  const ms = requests.reduce((sum, r) => sum + (r.ms || 0), 0)
  // A live trace: when a new request shows, its calls come in one after
  // another, each timing bar drawing to its length.
  const scope = React.useRef<HTMLDivElement>(null)
  const traceKey = requests.map((r) => r.id).join(',')
  useGSAP(
    () => {
      if (!traceKey) return
      return whenMotionAllowed(() => {
        const tl = gsap.timeline()
        tl.from('[data-call]', { opacity: 0, x: -6, duration: 0.22, stagger: 0.04, ease: 'power2.out', clearProps: 'opacity,transform' }, 0)
        tl.from('[data-bar]', { scaleX: 0, transformOrigin: 'left center', duration: 0.35, stagger: 0.04, ease: 'power2.out' }, 0.06)
      })
    },
    { scope, dependencies: [traceKey, hoodOpen], revertOnUpdate: true }
  )

  return (
    <AnimatePresence>
      {hoodOpen && (
        <motion.section
          aria-label="Under the hood"
          initial={{ y: 24, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 24, opacity: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="fixed inset-x-0 bottom-0 z-[45] flex h-[46dvh] flex-col border-t bg-popover shadow-pop lg:right-2 lg:bottom-2 lg:left-[232px] lg:h-[40dvh] lg:rounded-xl lg:border"
        >
          <header className="flex items-center gap-3 border-b px-3 py-2">
            <CodeXml className="size-4 text-primary" />
            <div className="min-w-0 flex-1">
              <h2 className="text-[13px] font-semibold">Under the hood</h2>
              <p className="truncate text-xs text-muted-foreground">
                {calls.length ? (
                  <>
                    {calls.length} Truto {calls.length === 1 ? 'call' : 'calls'} · {ms} ms ·{' '}
                    {accounts.size ? (
                      <>
                        {accounts.size}
                        <span className="max-sm:hidden"> connected</span> {accounts.size === 1 ? 'account' : 'accounts'}
                      </>
                    ) : (
                      <>
                        no<span className="max-sm:hidden"> connected</span> accounts yet
                      </>
                    )}
                  </>
                ) : (
                  'The Truto calls behind this screen'
                )}
              </p>
            </div>
            <Tooltip content="Read the calls again">
              <Button variant="ghost" size="icon-sm" aria-label="Read the calls again" onClick={() => query.refetch()}>
                <RotateCw className={cn('size-3.5', query.isFetching && 'animate-spin')} />
              </Button>
            </Tooltip>
            <Tooltip content={withShortcut('Hide', 'hood')}>
              <Button variant="ghost" size="icon-sm" aria-label="Hide Under the hood" onClick={() => setHoodOpen(false)}>
                <X className="size-4" />
              </Button>
            </Tooltip>
          </header>
          <div ref={scope} className="flex-1 overflow-y-auto overscroll-contain">
            {requests.length === 0 ? (
              <p className="px-4 py-8 text-center text-[13px] text-muted-foreground">{query.isPending ? 'Reading the calls…' : 'No Truto calls yet on this screen.'}</p>
            ) : (
              requests.map((r) => (
                <section key={r.id}>
                  <h3 className="sticky top-0 z-10 flex items-center gap-2 overflow-hidden border-b bg-popover px-3 py-1.5 text-xs whitespace-nowrap">
                    <span className="truncate font-mono font-medium">{r.route}</span>
                    <span className="shrink-0 text-muted-foreground">
                      <span className="max-sm:hidden">· your server </span>· {r.calls.length} {r.calls.length === 1 ? 'call' : 'calls'} · {since(r.at)}
                    </span>
                  </h3>
                  <ul>
                    {r.calls.map((call, i) => (
                      <CallRow key={i} call={call} maxMs={Math.max(...r.calls.map((c) => c.ms))} />
                    ))}
                  </ul>
                </section>
              ))
            )}
          </div>
          <footer className="flex items-center gap-1.5 border-t px-3 py-2 text-xs text-muted-foreground">
            <KeyRound className="size-3.5" /> Token stays on your server
          </footer>
        </motion.section>
      )}
    </AnimatePresence>
  )
}
