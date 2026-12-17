// For the demo and its tests: a fetch that refuses any address but this
// computer's (127.0.0.1), so the demo can never send anything out.
export class OutsideCallRefused extends Error {
  constructor(url) {
    super(`The demo never calls outside this computer: refused ${new URL(url).host}`)
    this.name = 'OutsideCallRefused'
  }
}

export function localOnlyFetch(inner = globalThis.fetch) {
  return (input, init) => {
    const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url
    if (new URL(url).hostname !== '127.0.0.1') return Promise.reject(new OutsideCallRefused(url))
    return inner(input, init)
  }
}

// Wraps the global fetch for the whole process. Answers the function that puts it back.
export function guardGlobalFetch() {
  const original = globalThis.fetch
  globalThis.fetch = localOnlyFetch(original)
  return () => {
    globalThis.fetch = original
  }
}
