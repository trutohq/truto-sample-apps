import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

export const badgeVariants = cva('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium [&_svg]:size-3', {
  variants: {
    tone: {
      neutral: 'bg-secondary text-muted-foreground',
      brand: 'bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-200',
      success: 'bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200',
      caution: 'bg-yellow-50 text-yellow-800 ring-1 ring-inset ring-yellow-300',
      warning: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200',
      late: 'bg-orange-50 text-orange-800 ring-1 ring-inset ring-orange-200',
      danger: 'bg-rose-50 text-rose-800 ring-1 ring-inset ring-rose-200',
      info: 'bg-sky-50 text-sky-800 ring-1 ring-inset ring-sky-200',
    },
  },
  defaultVariants: { tone: 'neutral' },
})

export function Badge({ className, tone, ...props }: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />
}
