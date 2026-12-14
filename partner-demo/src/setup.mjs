// SETUP.md, the prompt that rebuilds this app on the reader's own Truto
// account, read once at start and rendered to HTML for the setup page.
import { readFile } from 'node:fs/promises'
import { Marked } from 'marked'
import { esc } from './views.mjs'

export const SETUP_MD = await readFile(new URL('../SETUP.md', import.meta.url), 'utf8')

// Raw HTML in the Markdown is shown as text, never run.
const marked = new Marked({ gfm: true, renderer: { html: ({ text }) => esc(text) } })

export function renderSetup(markdown) {
  return marked.parse(markdown)
}

export const SETUP_HTML = renderSetup(SETUP_MD)
