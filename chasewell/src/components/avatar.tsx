import { cn } from '@/lib/utils'

// Initials on a soft tile, the same hue for the same name every time.
const HUES = [175, 205, 235, 265, 300, 335, 25, 55, 95, 140]

export function initials(name: string) {
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)
  return ((words[0]?.[0] || '?') + (words.length > 1 ? words[1][0] : '')).toUpperCase()
}

function hueOf(name: string) {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return HUES[h % HUES.length]
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const hue = hueOf(name)
  return (
    <span
      aria-hidden
      className={cn('inline-flex size-6 shrink-0 items-center justify-center rounded-md text-[10px] font-semibold tracking-wide', className)}
      style={{ background: `oklch(0.62 0.09 ${hue} / 0.18)`, color: `light-dark(oklch(0.42 0.09 ${hue}), oklch(0.85 0.08 ${hue}))` }}
    >
      {initials(name)}
    </span>
  )
}
