import { siHubspot, siQuickbooks } from 'simple-icons'
import { cn } from '@/lib/utils'

// Chasewell's mark: a rounded square with a rising tick over a coin.
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('size-8', className)} aria-hidden>
      <rect width="32" height="32" rx="9" fill="#0f766e" />
      <circle cx="13" cy="19" r="6.5" fill="none" stroke="#a8e3d8" strokeWidth="2.2" />
      <path d="M10.5 19.2l2 2 4-4.6" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M19 12.5l5.5-5M20.5 7.5h4v4" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark />
      <span className="text-[17px] font-semibold tracking-tight">Chasewell</span>
    </span>
  )
}

// A tile for each connected app, with the app's own mark (from Simple Icons, CC0).
const APP_STYLE = {
  hubspot: { icon: siHubspot, className: 'bg-[#fff1eb] ring-[#fed7c3]' },
  quickbooks: { icon: siQuickbooks, className: 'bg-[#ecf8ee] ring-[#c6e9cb]' },
} as const

export function AppTile({ integration, className }: { integration: keyof typeof APP_STYLE; className?: string }) {
  const { icon, className: style } = APP_STYLE[integration]
  return (
    <span className={cn('inline-flex size-11 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset', style, className)}>
      <svg viewBox="0 0 24 24" className="size-6" fill={`#${icon.hex}`} role="img" aria-label={icon.title}>
        <path d={icon.path} />
      </svg>
    </span>
  )
}
