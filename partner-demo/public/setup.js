// The setup page's script: copies the prompt. When the browser refuses the
// clipboard, it shows the whole prompt selected, with the keys to press.
const button = document.getElementById('copy-prompt')
const fallback = document.getElementById('copy-by-hand')
const box = document.getElementById('setup-prompt')
const keys = document.getElementById('copy-keys')

keys.textContent = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘ C' : 'Ctrl C'
button.hidden = false

button.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(box.value)
    button.textContent = 'Copied'
    setTimeout(() => (button.textContent = 'Copy prompt'), 2000)
  } catch {
    fallback.hidden = false
    box.focus()
    box.select()
  }
})
box.addEventListener('focus', () => box.select())
