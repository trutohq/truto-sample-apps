import { siHubspot, siQuickbooks } from 'simple-icons'
import { cn } from '@/lib/utils'

// Chasewell's mark: an open ring (the money going round) with a dot closing
// it (the payment that comes back). Drawn in the accent on a dark tile.
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('size-6', className)} aria-hidden>
      <rect width="32" height="32" rx="8" className="fill-[#0b0c0e] dark:fill-[#1e2025]" />
      <path d="M21.5 11.2A7.5 7.5 0 1 0 21.5 20.8" fill="none" stroke="#52d0b3" strokeWidth="3" strokeLinecap="round" />
      <circle cx="22.2" cy="16" r="2.2" fill="#ededef" />
    </svg>
  )
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-[-0.01em]">Chasewell</span>
    </span>
  )
}

// A tile for each connected app, with the app's own mark (from Simple Icons, CC0).
const APP_ICON = { hubspot: siHubspot, quickbooks: siQuickbooks } as const

export function AppTile({ integration, className }: { integration: keyof typeof APP_ICON; className?: string }) {
  const icon = APP_ICON[integration]
  return (
    <span className={cn('inline-flex size-9 shrink-0 items-center justify-center rounded-lg border bg-secondary', className)}>
      <svg viewBox="0 0 24 24" className="size-[18px]" fill={`#${icon.hex}`} role="img" aria-label={icon.title}>
        <path d={icon.path} />
      </svg>
    </span>
  )
}
