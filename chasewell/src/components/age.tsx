import { Badge } from '@/components/ui/badge'
import type { BucketKey, Tone } from '@/lib/api'
import { cn } from '@/lib/utils'
import { bucketOf } from '../../shared/ageing.mjs'
import { TONE_LABEL } from '../../shared/reminder.mjs'

// One sequential ramp for ageing: the same amber, stronger as the debt gets
// older. The colours are theme tokens (src/index.css), checked for contrast.
export const BUCKET_COLOR: Record<BucketKey, string> = {
  current: 'var(--age-0)',
  late_1_30: 'var(--age-1)',
  late_31_60: 'var(--age-2)',
  late_60_plus: 'var(--age-3)',
}

export const BUCKET_SHORT: Record<BucketKey, string> = { current: 'Not due', late_1_30: '1–30', late_31_60: '31–60', late_60_plus: '60+' }

export const bucketOfDays = (days: number) => bucketOf(days) as BucketKey

export function daysText(days: number) {
  return days > 0 ? `${days} ${days === 1 ? 'day' : 'days'} overdue` : days === 0 ? 'Due today' : `Due in ${-days} ${days === -1 ? 'day' : 'days'}`
}

export function AgeDot({ bucket, className }: { bucket: BucketKey; className?: string }) {
  return <span aria-hidden className={cn('inline-block size-2 shrink-0 rounded-full', className)} style={{ background: BUCKET_COLOR[bucket] }} />
}

// "96 days overdue", with a dot in the ageing colour. The text stays in the
// muted text colour, so it reads in both themes; the dot carries the age.
export function DaysLabel({ days, className }: { days: number; className?: string }) {
  return (
    <span className={cn('tabular inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground', className)}>
      <AgeDot bucket={bucketOfDays(days)} />
      {daysText(days)}
    </span>
  )
}

// Red only for "Final notice".
export function ToneBadge({ tone }: { tone: Tone }) {
  return <Badge tone={tone === 'final' ? 'danger' : tone === 'firm' ? 'outline' : 'accent'}>{TONE_LABEL[tone]}</Badge>
}
