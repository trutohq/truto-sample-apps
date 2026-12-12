import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

// Quiet labels: text in a muted pill, with colour only where it means
// something (the accent for "good", red only for a final notice).
export const badgeVariants = cva('inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-xs font-medium [&_svg]:size-3', {
  variants: {
    tone: {
      neutral: 'bg-secondary text-muted-foreground',
      outline: 'border border-border-strong text-muted-foreground',
      accent: 'bg-accent text-accent-foreground',
      danger: 'bg-destructive/12 text-destructive',
    },
  },
  defaultVariants: { tone: 'neutral' },
})

export function Badge({ className, tone, ...props }: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />
}
