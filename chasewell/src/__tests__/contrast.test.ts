// @vitest-environment node
// Every colour pair the screens use passes WCAG contrast, in both themes:
// text at 4.5:1, the accent, the ageing ramp and the final-notice red at 3:1
// against the surfaces they sit on. Reads the tokens from src/index.css.
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')

function tokens(selector: string) {
  const block = css.match(new RegExp(`(?:^|\\n)${selector.replace('.', '\\.')} \\{([^}]*)\\}`))?.[1]
  if (!block) throw new Error(`no ${selector} block in index.css`)
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map(([, k, v]) => [k, v.toLowerCase()]))
}

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

// `top` laid over `bottom` at `alpha`, as color-mix(in srgb, top alpha, bottom) paints it.
const mix = (top: string, bottom: string, alpha: number) =>
  '#' +
  [1, 3, 5]
    .map((i) => Math.round(parseInt(top.slice(i, i + 2), 16) * alpha + parseInt(bottom.slice(i, i + 2), 16) * (1 - alpha)))
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')

const SURFACES =['background', 'card', 'popover', 'secondary', 'hover']
const TEXT = ['foreground', 'muted-foreground']

for (const [theme, selector] of [
  ['light', ':root'],
  ['dark', '.dark'],
] as const) {
  describe(`${theme} theme`, () => {
    const t = tokens(selector)
    test('text reads at 4.5:1 on every surface', () => {
      for (const text of TEXT) for (const surface of SURFACES) expect(contrast(t[text], t[surface]), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(t['primary-foreground'], t.primary), 'button text').toBeGreaterThanOrEqual(4.5)
      expect(contrast(t['accent-foreground'], t.accent), 'chip text').toBeGreaterThanOrEqual(4.5)
      for (const surface of ['background', 'card', 'popover']) {
        expect(contrast(t.primary, surface === 'background' ? t.background : t[surface]), `accent text on ${surface}`).toBeGreaterThanOrEqual(4.5)
        expect(contrast(t.destructive, t[surface]), `final notice on ${surface}`).toBeGreaterThanOrEqual(4.5)
      }
    })

    test('the brand accent reads as text on every surface, and its ring and button stand out', () => {
      for (const surface of [...SURFACES, 'accent']) expect(contrast(t.primary, t[surface]), `accent text on ${surface}`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(t['primary-foreground'], t.primary), 'primary button text').toBeGreaterThanOrEqual(4.5)
      expect(contrast(t['accent-foreground'], t.accent), 'active nav text').toBeGreaterThanOrEqual(4.5)
      // A focus ring is a control boundary: 3:1 against what it sits on.
      for (const surface of SURFACES) expect(contrast(t.ring, t[surface]), `focus ring on ${surface}`).toBeGreaterThanOrEqual(3)
      // The mint marks (the active page bar, the trend line) are graphics: 3:1 on what they sit on.
      for (const surface of [...SURFACES, 'accent']) expect(contrast(t.mint, t[surface]), `mint on ${surface}`).toBeGreaterThanOrEqual(3)
    })

    test('avatar initials read at 4.5:1 on their tint, on every surface they sit on', () => {
      const keys = Object.keys(t).filter((k) => /^avatar-\d$/.test(k))
      expect(keys).toHaveLength(8)
      for (const key of keys) {
        for (const surface of ['card', 'hover', 'background']) {
          const tile = mix(t[key], t[surface], 0.16)
          expect(contrast(t[key], tile), `${key} on its tile over ${surface}`).toBeGreaterThanOrEqual(4.5)
        }
      }
    })

    test('the ageing ramp stands out at 3:1 and gets stronger with age', () => {
      const ramp = ['age-0', 'age-1', 'age-2', 'age-3'].map((k) => t[k])
      for (const [i, colour] of ramp.entries()) for (const surface of ['background', 'card']) expect(contrast(colour, t[surface]), `age-${i} on ${surface}`).toBeGreaterThanOrEqual(3)
      // Sequential: each step is further from the card than the one before.
      const distance = ramp.map((c) => contrast(c, t.card))
      expect([...distance].sort((a, b) => a - b)).toEqual(distance)
      // Neighbouring steps differ enough to tell apart as small dots (1.4:1 between them).
      for (let i = 1; i < ramp.length; i++) expect(contrast(ramp[i], ramp[i - 1]), `age-${i - 1} and age-${i}`).toBeGreaterThanOrEqual(1.4)
    })
  })
}
