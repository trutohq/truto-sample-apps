import * as React from 'react'
import { Download } from 'lucide-react'
import setup from '../../SETUP.md?raw'
import { SIGNUP_URL } from '@/components/brand'
import { CopyButton } from '@/components/copy-button'
import { MarkdownView } from '@/components/markdown'
import { PageHeader } from '@/components/shell'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { modKey } from '@/lib/shortcuts'

// The prompt that rebuilds Chasewell, bundled with the app, so the page works
// in demo mode and on a static deploy with no server. It calls no /api route.
export const SETUP_PROMPT = setup

const downloadHref = 'data:text/markdown;charset=utf-8,' + encodeURIComponent(setup)

// When the browser refuses the clipboard: the whole prompt, selected, ready for the copy keys.
function CopyByHand() {
  const ref = React.useRef<HTMLTextAreaElement>(null)
  React.useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  return (
    <div className="mt-4 space-y-2">
      <label htmlFor="setup-prompt" className="block text-[13px] font-medium">
        Press {modKey} C to copy the prompt
      </label>
      <textarea
        id="setup-prompt"
        ref={ref}
        readOnly
        value={setup}
        onFocus={(event) => event.currentTarget.select()}
        className="h-40 w-full resize-y rounded-lg border border-border-strong bg-background p-3 font-mono text-xs leading-relaxed text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      />
    </div>
  )
}

export function MakeThisForYourself() {
  const [copyByHand, setCopyByHand] = React.useState(false)
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Make this for yourself" />
      <p className="-mt-4 text-[13px] leading-6 text-muted-foreground sm:-mt-6">
        Paste this prompt into your coding agent in an empty folder, with your Truto API key ready.{' '}
        <a href={SIGNUP_URL} target="_blank" rel="noreferrer" className="font-medium text-foreground underline underline-offset-4 hover:text-primary">
          No account? Start free on Truto
        </a>
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <CopyButton text={setup} label="Copy prompt" copiedLabel="Copied" variant="default" size="default" onFailed={() => setCopyByHand(true)} />
        <a href={downloadHref} download="SETUP.md" className={buttonVariants({ variant: 'outline' })}>
          <Download />
          Download SETUP.md
        </a>
      </div>
      {copyByHand && <CopyByHand />}
      <Card className="mt-6 px-4 py-5 sm:px-6 sm:py-6">
        <MarkdownView text={setup} />
      </Card>
    </div>
  )
}
