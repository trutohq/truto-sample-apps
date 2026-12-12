import { motion } from 'motion/react'
import { Loader2, ShieldCheck } from 'lucide-react'
import { AppTile } from '@/components/brand'
import { PageHeader } from '@/components/shell'
import { LoadError } from '@/components/states'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/misc'
import type { AppConnection } from '@/lib/api'
import { useAccounts, useConnect } from '@/lib/hooks'
import { cn } from '@/lib/utils'

function Status({ app }: { app: AppConnection }) {
  const status = app.account?.status
  const [label, dot] = !status
    ? ['Not connected', 'bg-subtle']
    : status === 'active'
      ? ['Active', 'bg-primary']
      : status === 'reconnect'
        ? ['Needs reconnect', 'bg-age-2']
        : [status[0].toUpperCase() + status.slice(1).replace(/_/g, ' '), 'bg-subtle']
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span aria-hidden className={cn('size-1.5 rounded-full', dot)} />
      {label}
    </span>
  )
}

// One row per app: tile, name, what it brings, status and, when there is something to do, one action.
function AppRow({ app, index }: { app: AppConnection; index: number }) {
  const connect = useConnect()
  const pending = connect.isPending && connect.variables?.integration === app.integration
  const status = app.account?.status
  return (
    <motion.li
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05, duration: 0.2, ease: 'easeOut' }}
      className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 sm:px-5"
    >
      <AppTile integration={app.integration} />
      <div className="min-w-0 flex-1">
        <h2 className="text-[13px] font-medium">{app.label}</h2>
        <p className="text-[13px] text-muted-foreground">{app.description}</p>
      </div>
      <Status app={app} />
      {status !== 'active' && (
        <Button
          variant={status === 'reconnect' ? 'default' : 'outline'}
          disabled={connect.isPending}
          onClick={() => connect.mutate({ integration: app.integration, accountId: status === 'reconnect' ? app.account!.id : undefined })}
        >
          {pending && <Loader2 className="animate-spin" />}
          {status === 'reconnect' ? 'Reconnect' : 'Connect'}
        </Button>
      )}
    </motion.li>
  )
}

export function Connections() {
  const accounts = useAccounts()
  const name = accounts.data?.workspace.name || 'Northwind Dental'
  return (
    <>
      <PageHeader title="Connections" description={`Connect the apps ${name} already uses.`} />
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
            <ul className="divide-y">
              {accounts.data.apps.map((app, i) => (
                <AppRow key={app.integration} app={app} index={i} />
              ))}
            </ul>
          </Card>
        )}
        <p className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5 shrink-0" />
          Connections run through Truto. Chasewell never sees your passwords.
        </p>
      </div>
    </>
  )
}
