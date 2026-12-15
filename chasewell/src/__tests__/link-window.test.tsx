import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'

// The tests run with css: false, so the page's stylesheet is read from disk and
// put in the document, as the browser would have it.
const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8')

afterEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  document.documentElement.className = ''
})

describe("Truto Link's window", () => {
  for (const theme of ['dark', 'light'] as const) {
    test(`stays light in the ${theme} theme, so it can be seen`, () => {
      const style = document.createElement('style')
      style.textContent = css
      document.head.append(style)
      document.documentElement.classList.toggle('dark', theme === 'dark')
      // The iframe the Link SDK 1.3.6 adds to the body.
      const frame = document.createElement('iframe')
      frame.id = 'truto-link-iframe'
      document.body.append(frame)
      expect(getComputedStyle(frame).getPropertyValue('color-scheme')).toBe('light')
      // Above the page's own layers. jsdom draws no layers: `npm run check:connect`
      // checks in a real browser that a click lands on the window.
      expect(getComputedStyle(frame).zIndex).toBe('2147483646')
    })
  }
})
