import type * as React from 'react'
import { Link } from 'react-router'
import { AlertTriangle, PlugZap, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'

export function EmptyState({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon: React.ReactNode
  title: string
  children?: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-14 text-center', className)}>
      <span className="mb-4 inline-flex size-12 items-center justify-center rounded-full bg-brand-50 text-brand-700 [&_svg]:size-6">{icon}</span>
      <h2 className="text-base font-semibold">{title}</h2>
      {children && <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

// The state of a screen whose data could not load. "Not connected" and
// "needs reconnect" answers send the user to Connections instead.
export function LoadError({ error, retry, what }: { error: unknown; retry: () => void; what: string }) {
  if (error instanceof ApiError && (error.code === 'not_connected' || error.code === 'needs_reconnect')) {
    return (
      <EmptyState
        icon={<PlugZap />}
        title={error.code === 'not_connected' ? 'Connect your apps' : 'Reconnect your apps'}
        action={
          <Button asChild size="lg">
            <Link to="/connections">Go to Connections</Link>
          </Button>
        }
      >
        {error.message}
      </EmptyState>
    )
  }
  return (
    <div role="alert" className="flex flex-col items-center px-6 py-14 text-center">
      <span className="mb-4 inline-flex size-12 items-center justify-center rounded-full bg-rose-50 text-rose-700">
        <AlertTriangle className="size-6" />
      </span>
      <h2 className="text-base font-semibold">Couldn't load {what}.</h2>
      <p className="mt-1.5 max-w-md text-sm break-words text-muted-foreground">{error instanceof Error ? error.message : String(error)}</p>
      <Button variant="outline" size="lg" className="mt-5" onClick={retry}>
        <RefreshCw /> Try again
      </Button>
    </div>
  )
}
