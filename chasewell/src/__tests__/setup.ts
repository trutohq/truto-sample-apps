import { afterEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

// jsdom lacks these browser parts that the pages, Radix and cmdk use.
// matchMedia answers "no" to every query: no wide screen, no motion allowed,
// so no GSAP animation runs in the tests.
if (typeof window !== 'undefined') {
  window.matchMedia = (query: string) =>
    ({ matches: query === '(min-width: 768px)', media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList
  window.scrollTo = () => {}
  Element.prototype.scrollIntoView = function () {}
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  // Connect first checks that Truto Link's page can be reached. The tests stay
  // off the network: that check gets an empty answer, as a no-cors request
  // does from a live host. A test that wants it to fail spies on fetch.
  const realFetch = globalThis.fetch
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) =>
    String(input instanceof Request ? input.url : input).startsWith('https://app.truto.one/') ? Promise.resolve(new Response(null)) : realFetch(input, init)
}

afterEach(() => {
  if (typeof window === 'undefined') return
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})
