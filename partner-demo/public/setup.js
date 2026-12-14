// The setup page's script: copies the prompt. When the browser refuses the
// clipboard, it shows the whole prompt selected, with the keys to press.

// Wires the Copy prompt button. Takes the page's elements and a clipboard,
// so tests can run it in Node with a stub.
export function wireCopy({ button, fallback, box, keys }, { clipboard, platform = '' }) {
  keys.textContent = /Mac|iPhone|iPad/.test(platform) ? '⌘ C' : 'Ctrl C'
  button.hidden = false

  const copy = async () => {
    try {
      await clipboard.writeText(box.value)
      button.textContent = 'Copied'
      setTimeout(() => (button.textContent = 'Copy prompt'), 2000)
    } catch {
      fallback.hidden = false
      box.focus()
      box.select()
    }
  }
  button.addEventListener('click', copy)
  box.addEventListener('focus', () => box.select())
  return copy
}

if (typeof document !== 'undefined') {
  wireCopy(
    {
      button: document.getElementById('copy-prompt'),
      fallback: document.getElementById('copy-by-hand'),
      box: document.getElementById('setup-prompt'),
      keys: document.getElementById('copy-keys'),
    },
    { clipboard: navigator.clipboard, platform: navigator.platform || navigator.userAgent },
  )
}
