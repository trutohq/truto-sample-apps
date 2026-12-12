import * as React from 'react'
import { cn } from '@/lib/utils'

// A surface one step up from the canvas, with a hairline edge. Used sparingly:
// most groups are separated by space, not boxes.
export function Card({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card" className={cn('card-edge rounded-xl border bg-card', className)} {...props} />
}

// A section's title row: a calm 13px title in the muted colour, and an optional aside.
export function SectionTitle({ title, aside, className }: { title: React.ReactNode; aside?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('mb-3 flex min-h-7 items-center justify-between gap-3', className)}>
      <h2 className="text-[13px] font-medium text-muted-foreground">{title}</h2>
      {aside}
    </div>
  )
}
