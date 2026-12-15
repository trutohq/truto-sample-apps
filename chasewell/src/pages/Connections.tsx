import * as React from 'react'
import { motion } from 'motion/react'
import { Loader2 } from 'lucide-react'
import { siHubspot, siQuickbooks } from 'simple-icons'
import { AppTile } from '@/components/brand'
import { gsap, useGSAP, whenMotionAllowed } from '@/lib/gsap'
import { PageHeader } from '@/components/shell'
import { LoadError } from '@/components/states'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/misc'
import { ConfirmDialog } from '@/components/ui/sheet'
import type { AppConnection } from '@/lib/api'
import { useAccounts, useConnect, useConnecting, useDisconnect, useDisconnecting } from '@/lib/hooks'
import { cn } from '@/lib/utils'

const APP_ICONS = { hubspot: siHubspot, quickbooks: siQuickbooks } as const

function Status({ app, className }: { app: AppConnection; className?: string }) {
  const status = app.account?.status
  const [label, dot] = !status
    ? ['Not connected', 'bg-subtle']
    : status === 'active'
      ? ['Active', 'bg-primary']
      : status === 'reconnect'
        ? ['Needs reconnect', 'bg-age-2']
        : [status[0].toUpperCase() + status.slice(1).replace(/_/g, ' '), 'bg-subtle']
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs text-muted-foreground', className)}>
      <span aria-hidden className={cn('size-1.5 rounded-full', dot)} />
      {label}
    </span>
  )
}

// One row per app: tile, name, what it brings, status and its actions:
// Disconnect whenever it has an account, whatever its status, and Connect or
// Reconnect when it is not active.
function AppRow({ app, index }: { app: AppConnection; index: number }) {
  const connect = useConnect()
  const disconnect = useDisconnect()
  // Any Connect, Reconnect or Disconnect still running, on this row or elsewhere, keeps every button off.
  const connecting = useConnecting()
  const disconnecting = useDisconnecting()
  const busy = connecting || disconnecting
  const pending = connect.isPending && connect.variables?.integration === app.integration
  const removing = disconnect.isPending && disconnect.variables?.integration === app.integration
  const status = app.account?.status
  const account = app.account
  // The dialog gives the focus back to Disconnect, which is off while it runs and
  // gone once it worked. When it settles, the row's first button takes the focus:
  // Connect after it worked, Disconnect again after it failed.
  const row = React.useRef<HTMLLIElement>(null)
  const refocus = React.useRef(false)
  React.useEffect(() => {
    if (!refocus.current || disconnect.isPending) return
    refocus.current = false
    row.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  })
  return (
    <motion.li
      ref={row}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05, duration: 0.2, ease: 'easeOut' }}
      // A phone puts the status under the name and description, with the button on the right.
      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-4 sm:flex sm:gap-x-4 sm:px-5"
    >
      <AppTile integration={app.integration} className="row-span-2" />
      <div className="min-w-0 sm:flex-1">
        <h2 className="text-[13px] font-medium">{app.label}</h2>
        <p className="text-[13px] text-muted-foreground">{app.description}</p>
      </div>
      <Status app={app} className="col-start-2 row-start-2" />
      {(account || status !== 'active') && (
        // A phone stacks the buttons on the right, the main one on top.
        <div className="col-start-3 row-span-2 row-start-1 flex flex-col-reverse items-end gap-1 sm:flex-row sm:items-center sm:gap-2">
          {account && (
            <ConfirmDialog
              title={`Disconnect ${app.label}?`}
              description={`Chasewell stops reading it. Your ${app.label} data isn't deleted. You can connect again any time, with the same or a different account.`}
              action="Disconnect"
              onConfirm={() => {
                refocus.current = true
                disconnect.mutate({ integration: app.integration, accountId: account.id, label: app.label })
              }}
              trigger={
                <Button variant="ghost" disabled={busy}>
                  {removing && <Loader2 className="animate-spin" />}
                  Disconnect
                </Button>
              }
            />
          )}
          {status !== 'active' && (
            <Button
              variant={status === 'reconnect' ? 'default' : 'outline'}
              disabled={busy}
              onClick={() => connect.mutate({ integration: app.integration, accountId: status === 'reconnect' ? account!.id : undefined, label: app.label })}
            >
              {pending && <Loader2 className="animate-spin" />}
              {status === 'reconnect' ? 'Reconnect' : 'Connect'}
            </Button>
          )}
        </div>
      )}
    </motion.li>
  )
}

// Chasewell → Truto → each app, drawn as lines that draw themselves, with
// dots flowing along the line of each app that is Active.
const NODE_Y = [44, 136]
const routeTo = (y: number) => `M180 90 L360 90 C410 90 410 ${y} 460 ${y}`

function ConnectionMap({ apps }: { apps: AppConnection[] }) {
  const scope = React.useRef<SVGSVGElement>(null)
  const activeKey = apps.map((a) => `${a.integration}:${a.account?.status || 'none'}`).join('|')
  useGSAP(
    () =>
      whenMotionAllowed(() => {
        // Animate only what is drawn (no warning for a kind of line that is not
        // there), and always to the full end state: a from() started again
        // mid-way would take a half-faded node as its end, and leave it so.
        const svg = scope.current
        const all = (selector: string) => (svg ? Array.from(svg.querySelectorAll(selector)) : [])
        const on = all('[data-line="on"]')
        const off = all('[data-line="off"]')
        // A dashed line (not connected) fades in; DrawSVG would replace its dashes.
        if (on.length) gsap.fromTo(on, { drawSVG: '0%' }, { drawSVG: '100%', duration: 0.7, ease: 'power2.inOut', stagger: 0.12 })
        if (off.length) gsap.fromTo(off, { opacity: 0 }, { opacity: 1, duration: 0.4 })
        gsap.fromTo(all('[data-node]'), { opacity: 0, scale: 0.96 }, { opacity: 1, scale: 1, transformOrigin: '50% 50%', duration: 0.3, stagger: 0.08, ease: 'power2.out' })
        for (const dot of gsap.utils.toArray<SVGCircleElement>('[data-dot]')) {
          gsap.to(dot, {
            onStart: () => void gsap.set(dot, { opacity: 1 }),
            motionPath: { path: `#${dot.dataset.dot}`, align: `#${dot.dataset.dot}`, alignOrigin: [0.5, 0.5] },
            duration: 2.4,
            ease: 'none',
            repeat: -1,
            delay: 0.7 + Number(dot.dataset.offset) * 0.8,
          })
        }
      }),
    { scope, dependencies: [activeKey], revertOnUpdate: true }
  )
  return (
    <svg ref={scope} viewBox="0 0 640 180" className="h-auto w-full" role="img" aria-label={`Chasewell connects to ${apps.map((a) => a.label).join(' and ')} through Truto`}>
      {apps.slice(0, 2).map((app, i) => {
        const active = app.account?.status === 'active'
        return (
          <g key={app.integration}>
            <path
              id={`route-${app.integration}`}
              data-line={active ? 'on' : 'off'}
              d={routeTo(NODE_Y[i])}
              fill="none"
              strokeWidth="1.5"
              strokeDasharray={active ? undefined : '4 4'}
              className={active ? 'stroke-primary/60' : 'stroke-border-strong'}
            />
            {active &&
              [0, 1, 2].map((k) => (
                <circle key={k} data-dot={`route-${app.integration}`} data-offset={k} r="2.5" className="fill-primary" opacity="0" />
              ))}
            <g data-node>
              <rect x="460" y={NODE_Y[i] - 22} width="170" height="44" rx="10" className="fill-card stroke-border-strong" />
              <svg x="472" y={NODE_Y[i] - 10} width="20" height="20" viewBox="0 0 24 24">
                <path d={APP_ICONS[app.integration].path} fill={`#${APP_ICONS[app.integration].hex}`} />
              </svg>
              {/* The status is in the list below; the line shows it here (solid with dots, or dashed). */}
              <text x="500" y={NODE_Y[i] + 4} className="fill-foreground text-[12px] font-medium">
                {app.label}
              </text>
            </g>
          </g>
        )
      })}
      <g data-node>
        <rect x="10" y="68" width="170" height="44" rx="10" className="fill-card stroke-border-strong" />
        {/* Chasewell's mark (components/brand.tsx), at 24 of its 32 units. */}
        <g transform="translate(22 78) scale(0.75)">
          <rect width="32" height="32" rx="8" className="fill-[#0b0c0e] dark:fill-[#1e2025]" />
          <path d="M21.5 11.2A7.5 7.5 0 1 0 21.5 20.8" fill="none" stroke="#52d0b3" strokeWidth="3" strokeLinecap="round" />
          <circle cx="22.2" cy="16" r="2.2" fill="#ededef" />
        </g>
        <text x="56" y="95" className="fill-foreground text-[12px] font-medium">
          Chasewell
        </text>
      </g>
      <g data-node>
        <rect x="250" y="76" width="110" height="28" rx="14" className="fill-secondary stroke-border-strong" />
        <text x="305" y="94" textAnchor="middle" className="fill-muted-foreground text-[11px] font-medium">
          Truto
        </text>
      </g>
    </svg>
  )
}

export function Connections() {
  const accounts = useAccounts()
  return (
    <>
      <PageHeader title="Connections" />
      <div className="max-w-3xl">
        {accounts.isPending ? (
          <Card className="divide-y">
            {[0, 1].map((i) => (
              <div key={i} className="flex items-center gap-4 px-5 py-4">
                <Skeleton className="size-9 rounded-lg" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3.5 w-56" />
                </div>
              </div>
            ))}
          </Card>
        ) : accounts.isError ? (
          <Card>
            <LoadError error={accounts.error} retry={() => accounts.refetch()} what="your connections" />
          </Card>
        ) : (
          <Card>
            {/* Phones get the list alone: the map's labels would be too small to read. */}
            <div className="hidden border-b px-6 py-5 sm:block">
              <ConnectionMap apps={accounts.data.apps} />
            </div>
            <ul className="divide-y">
              {accounts.data.apps.map((app, i) => (
                <AppRow key={app.integration} app={app} index={i} />
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  )
}
