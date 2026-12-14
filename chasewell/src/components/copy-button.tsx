// Adapted from Watermelon UI's "copy" (MIT, ui.watermelon.sh): the icon
// swaps to a tick with a short blur-scale animation once the text is copied.
import * as React from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { CheckIcon, CopyIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export async function copyText(text: string) {
  await navigator.clipboard.writeText(text)
}

export function CopyButton({
  text,
  label = 'Copy',
  copiedLabel = 'Copied',
  variant = 'outline',
  size = 'sm',
  className,
  onFailed,
}: {
  text: string
  label?: string
  copiedLabel?: string
  variant?: 'outline' | 'default' | 'secondary' | 'ghost'
  size?: 'sm' | 'default' | 'lg'
  className?: string
  // Called when the browser refuses the clipboard, so the page can offer another way.
  onFailed?: () => void
}) {
  const [copied, setCopied] = React.useState(false)
  const [failed, setFailed] = React.useState(false)
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined)
  React.useEffect(() => () => clearTimeout(timer.current), [])

  async function copy() {
    try {
      await copyText(text)
      setFailed(false)
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 2000)
    } catch {
      setFailed(true)
      onFailed?.()
    }
  }

  return (
    <Button type="button" variant={variant} size={size} onClick={copy} className={cn('min-w-20', className)} aria-live="polite">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={copied ? 'check' : 'copy'}
          initial={{ scale: 0, opacity: 0.4, filter: 'blur(4px)' }}
          animate={{ scale: 1, opacity: 1, filter: 'blur(0px)' }}
          exit={{ scale: 0, opacity: 0.4, filter: 'blur(4px)' }}
          transition={{ duration: 0.18 }}
          className="inline-flex"
        >
          {copied ? <CheckIcon className="text-primary" /> : <CopyIcon />}
        </motion.span>
      </AnimatePresence>
      {failed ? 'Copy failed' : copied ? copiedLabel : label}
    </Button>
  )
}
