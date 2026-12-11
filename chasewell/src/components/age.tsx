import { Badge } from '@/components/ui/badge'
import type { BucketKey, Tone } from '@/lib/api'
import { bucketOf } from '../../shared/ageing.mjs'
import { TONE_LABEL } from '../../shared/reminder.mjs'

// One colour per ageing bucket, used by the chart and the badges.
export const BUCKET_COLOR: Record<BucketKey, string> = {
  current: '#94a3b8',
  late_1_30: '#14a38f',
  late_31_60: '#d97706',
  late_60_plus: '#e11d48',
}

const BUCKET_TONE = { current: 'neutral', late_1_30: 'brand', late_31_60: 'warning', late_60_plus: 'danger' } as const

const bucketOfDays = (days: number) => bucketOf(days) as BucketKey

export function DaysBadge({ days }: { days: number }) {
  const text = days > 0 ? `${days} ${days === 1 ? 'day' : 'days'} overdue` : days === 0 ? 'Due today' : `Due in ${-days} ${days === -1 ? 'day' : 'days'}`
  return <Badge tone={BUCKET_TONE[bucketOfDays(days)]} className="tabular">{text}</Badge>
}

const TONE_STYLE = { friendly: 'brand', firm: 'warning', final: 'danger' } as const

export function ToneBadge({ tone }: { tone: Tone }) {
  return <Badge tone={TONE_STYLE[tone]}>{TONE_LABEL[tone]}</Badge>
}
