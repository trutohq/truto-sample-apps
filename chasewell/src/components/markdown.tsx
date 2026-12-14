// Renders Markdown with GitHub's tables and task lists. Raw HTML in the text
// is shown as text, never run: react-markdown leaves it out without rehype-raw.
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

const components: Components = {
  h1: ({ children }) => <h2 className="mt-0 mb-4 text-lg leading-7 font-semibold tracking-[-0.01em] text-foreground">{children}</h2>,
  h2: ({ children }) => <h3 className="mt-10 mb-3 border-t pt-6 text-[15px] leading-6 font-semibold text-foreground">{children}</h3>,
  h3: ({ children }) => <h4 className="mt-6 mb-2 text-[13px] leading-5 font-semibold text-foreground">{children}</h4>,
  p: ({ children }) => <p className="my-3">{children}</p>,
  ul: ({ children, className }) => (
    <ul className={className?.includes('contains-task-list') ? 'my-3 space-y-1.5 pl-0' : 'my-3 list-disc space-y-1.5 pl-5'}>{children}</ul>
  ),
  ol: ({ children }) => <ol className="my-3 list-decimal space-y-1.5 pl-5">{children}</ol>,
  // A task item stays a block, so its text flows as one sentence; the checkbox hangs in the left padding.
  li: ({ children, className }) => <li className={className?.includes('task-list-item') ? 'relative list-none pl-6' : 'pl-1'}>{children}</li>,
  input: ({ type, checked }) =>
    type === 'checkbox' ? <input type="checkbox" checked={checked} readOnly disabled aria-hidden className="absolute top-1.5 left-0 size-3.5 accent-primary" /> : null,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer noopener" className="font-medium text-primary underline-offset-4 hover:underline">
      {children}
    </a>
  ),
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  code: ({ children, className }) =>
    className ? (
      <code className={className}>{children}</code>
    ) : (
      <code className="rounded bg-secondary px-1 py-px font-mono text-[12px] break-words text-foreground">{children}</code>
    ),
  pre: ({ children }) => (
    <pre className="my-4 overflow-x-auto rounded-lg border bg-background p-4 font-mono text-xs leading-relaxed text-foreground [&_code]:bg-transparent [&_code]:p-0">
      {children}
    </pre>
  ),
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto rounded-lg border" tabIndex={0} role="region" aria-label="Table">
      <table className="w-full border-collapse text-left text-[13px]">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border-b bg-secondary px-3 py-2 align-top text-xs font-medium whitespace-nowrap text-muted-foreground">{children}</th>,
  td: ({ children }) => <td className="border-b border-border/60 px-3 py-2 align-top">{children}</td>,
}

export function MarkdownView({ text }: { text: string }) {
  return (
    <div className="text-[13px] leading-6 text-muted-foreground [&_tr:last-child>td]:border-0">
      <Markdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </Markdown>
    </div>
  )
}
