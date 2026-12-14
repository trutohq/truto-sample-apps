import { cn } from '@/lib/utils'

// Initials on a soft tile of one of 8 palette colours (--avatar-0..7 in
// index.css), the same colour for the same name on every screen.
const PALETTE_SIZE = 8

export function initials(name: string) {
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)
  return ((words[0]?.[0] || '?') + (words.length > 1 ? words[1][0] : '')).toUpperCase()
}

export function paletteIndex(name: string) {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h % PALETTE_SIZE
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const colour = `var(--avatar-${paletteIndex(name)})`
  return (
    <span
      aria-hidden
      className={cn('inline-flex size-6 shrink-0 items-center justify-center rounded-md text-[10px] font-semibold tracking-wide', className)}
      style={{ background: `color-mix(in srgb, ${colour} 16%, transparent)`, color: colour }}
    >
      {initials(name)}
    </span>
  )
}
