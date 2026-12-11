import { motion } from 'motion/react'
import { Check, Loader2, ShieldCheck } from 'lucide-react'
import { AppTile } from '@/components/brand'
import { PageHeader } from '@/components/shell'
import { LoadError } from '@/components/states'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/misc'
import type { AppConnection } from '@/lib/api'
import { useAccounts, useConnect } from '@/lib/hooks'

function Status({ app }: { app: AppConnection }) {
  const status = app.account?.status
  if (!status) return <Badge>Not connected</Badge>
  if (status === 'active') return <Badge tone="success">Active</Badge>
  if (status === 'reconnect') return <Badge tone="warning">Needs reconnect</Badge>
  return <Badge tone="info">{status[0].toUpperCase() + status.slice(1).replace(/_/g, ' ')}</Badge>
}

// Adapted from Watermelon UI's integration card (MIT): app tile, name, what it brings, status and one action.
function AppCard({ app, index }: { app: AppConnection; index: number }) {
  const connect = useConnect()
  const pending = connect.isPending && connect.variables?.integration === app.integration
  const status = app.account?.status
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.06, duration: 0.25 }}>
      <Card className="flex h-full flex-col gap-5 p-4 transition-shadow hover:shadow-md sm:p-6">
        <div className="flex items-start gap-4">
          <AppTile integration={app.integration} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="text-base font-semibold">{app.label}</h2>
              <Status app={app} />
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{app.description}</p>
          </div>
        </div>
        <div className="mt-auto flex items-center justify-between gap-3 border-t pt-4">
          <span className="text-xs text-muted-foreground">{app.account ? `Account ${app.account.id.slice(0, 8)}` : 'Not linked yet'}</span>
          {status === 'active' ? (
            <Button variant="secondary" disabled className="disabled:opacity-100">
              <Check className="text-brand-700" /> Connected
            </Button>
          ) : (
            <Button
              disabled={connect.isPending}
              onClick={() => connect.mutate({ integration: app.integration, accountId: status === 'reconnect' ? app.account!.id : undefined })}
            >
              {pending && <Loader2 className="animate-spin" />}
              {status === 'reconnect' ? 'Reconnect' : 'Connect'}
            </Button>
          )}
        </div>
      </Card>
    </motion.div>
  )
}

export function Connections() {
  const accounts = useAccounts()
  const name = accounts.data?.workspace.name || 'Northwind Dental'
  return (
    <>
      <PageHeader title="Connections" description={`Connect the apps ${name} already uses.`} />
      {accounts.isPending ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1].map((i) => (
            <Card key={i} className="p-6">
              <div className="flex gap-4">
                <Skeleton className="size-11 rounded-lg" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-5 w-40" />
                  <Skeleton className="h-4 w-56" />
                </div>
              </div>
              <Skeleton className="mt-8 h-9 w-full" />
            </Card>
          ))}
        </div>
      ) : accounts.isError ? (
        <Card>
          <LoadError error={accounts.error} retry={() => accounts.refetch()} what="your connections" />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {accounts.data.apps.map((app, i) => (
            <AppCard key={app.integration} app={app} index={i} />
          ))}
        </div>
      )}
      <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
        <ShieldCheck className="size-4 shrink-0 text-brand-700" />
        Connections run through Truto. Chasewell never sees your passwords.
      </p>
    </>
  )
}
