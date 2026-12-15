import * as React from 'react'

// Keyboard shortcuts. One list, used by the handlers, the tooltips and the
// shortcut sheet, so a shortcut is never shown that does not work.
export const SHORTCUTS = {
  command: { keys: ['⌘', 'K'], label: 'Open the command menu' },
  help: { keys: ['?'], label: 'Show keyboard shortcuts' },
  hood: { keys: ['U'], label: 'Show or hide Under the hood' },
  theme: { keys: ['T'], label: 'Switch between dark and light' },
  goOverview: { keys: ['G', 'O'], label: 'Go to Overview' },
  goCollections: { keys: ['G', 'C'], label: 'Go to Collections' },
  goAgent: { keys: ['G', 'A'], label: 'Go to AI agent' },
  goConnections: { keys: ['G', 'N'], label: 'Go to Connections' },
  down: { keys: ['J'], label: 'Next customer' },
  up: { keys: ['K'], label: 'Previous customer' },
  open: { keys: ['Enter'], label: 'Open the customer' },
  select: { keys: ['X'], label: 'Select or unselect the customer' },
  search: { keys: ['/'], label: 'Search customers' },
  remind: { keys: ['R'], label: 'Mark as reminded' },
  copy: { keys: ['C'], label: 'Copy the reminder email' },
  close: { keys: ['Esc'], label: 'Close' },
} as const

export type ShortcutName = keyof typeof SHORTCUTS

export const SHORTCUT_GROUPS: { title: string; names: ShortcutName[] }[] = [
  { title: 'General', names: ['command', 'help', 'hood', 'theme', 'close'] },
  { title: 'Go to', names: ['goOverview', 'goCollections', 'goAgent', 'goConnections'] },
  { title: 'Collections', names: ['down', 'up', 'open', 'select', 'search'] },
  { title: 'A customer', names: ['remind', 'copy'] },
]

// "Mark as reminded · R": a button's tooltip names its shortcut.
export function withShortcut(label: string, name: ShortcutName) {
  return `${label} · ${SHORTCUTS[name].keys.join(' ')}`
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
export const modKey = isMac ? '⌘' : 'Ctrl'

// True while Truto Link's window (the SDK's full-screen frame) is open: the
// page behind it takes no shortcuts, not even ⌘K.
const linkWindowOpen = () => Boolean(document.getElementById('truto-link-iframe'))

// True while a person is typing, or while a window or dialog that owns the
// keyboard (Truto Link, the command menu, the shortcut sheet) is open:
// single-key shortcuts wait. A checkbox, radio or button is not typing.
export function isTyping(event: KeyboardEvent) {
  if (linkWindowOpen()) return true
  const target = event.target as HTMLElement | null
  if (!target || typeof target.closest !== 'function') return false
  const field = target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')
  if (field && !(field instanceof HTMLInputElement && ['checkbox', 'radio', 'button', 'submit', 'reset'].includes(field.type))) return true
  return Boolean(document.querySelector('[data-keyboard-owner]'))
}

const CONTROLS =
  'button, a[href], summary, input, select, textarea, [role=button], [role=link], [role=checkbox], [role=menuitem], [role=option], [role=tab], [role=switch]'

// True when the key went to a control that Enter or Space presses.
function onControl(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null
  return Boolean(target && typeof target.closest === 'function' && target.closest(CONTROLS))
}

// The key a shortcut matches on: a letter in lower case, or the key's name.
const keyOf = (event: KeyboardEvent) => (event.key.length === 1 ? event.key.toLowerCase() : event.key)

// The "G then letter" sequences: G starts one, the next key within 1.2 s ends
// it. `sequenceEvent` is that next key's event, set before any shortcut sees it.
let sequenceStart = 0
let sequenceEvent: KeyboardEvent | null = null

// Runs `handler` on `key` ('j', 'Enter', '?', 'g o', 'mod+k'). Plain keys never
// fire while typing or with Ctrl, ⌘ or Alt held; 'mod+k' fires anywhere.
export function useShortcut(key: string, handler: (event: KeyboardEvent) => void, { enabled = true }: { enabled?: boolean } = {}) {
  const latest = React.useRef(handler)
  React.useEffect(() => {
    latest.current = handler
  })
  React.useEffect(() => {
    if (!enabled) return
    const [first, second] = key.split(' ')
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented && key !== 'Escape') return
      if (key === 'mod+k') {
        if (linkWindowOpen()) return
        if ((event.metaKey || event.ctrlKey) && keyOf(event) === 'k') {
          event.preventDefault()
          latest.current(event)
        }
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event)) return
      const pressed = keyOf(event)
      // Enter and Space on a focused button, link or checkbox press that
      // control, as they would anywhere else: no shortcut takes them.
      if ((pressed === 'Enter' || pressed === ' ') && onControl(event)) return
      if (second) {
        if (pressed === second && sequenceEvent === event) {
          event.preventDefault()
          latest.current(event)
        }
        return
      }
      // A key that ends a G sequence belongs to the sequence, not to this shortcut.
      if (pressed === first && sequenceEvent !== event) {
        event.preventDefault()
        latest.current(event)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [key, enabled])
}

// Starts G sequences. Mounted once, by the shell.
export function useSequenceStarter() {
  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event)) return
      if (keyOf(event) === 'g') {
        sequenceStart = Date.now()
        sequenceEvent = null
        return
      }
      // The key right after G (within 1.2 s) ends the sequence.
      sequenceEvent = sequenceStart && Date.now() - sequenceStart < 1200 ? event : null
      sequenceStart = 0
    }
    // Capture, so the start is set before any shortcut on the same key runs.
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])
}
