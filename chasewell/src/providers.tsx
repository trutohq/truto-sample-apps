import * as React from 'react'
import { createPortal } from 'react-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'motion/react'
import { Toaster } from 'sonner'
import { TooltipProvider } from '@/components/ui/misc'
import { useConnecting, useMediaQuery } from '@/lib/hooks'
import { ThemeProvider, useTheme } from '@/lib/theme'
import { UiProvider } from '@/lib/ui'

export function makeQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: true, staleTime: 30_000 } } })
}

// The toasts go straight in the body, above Truto Link's window (z-index
// 2147483646 in index.css): inside #root they would sit under it in the dark
// theme, and a message shown while the window is open could not be seen.
// On a phone the window fills the screen and its buttons are at the bottom,
// so while it is open the toasts show at the top.
function ThemedToaster() {
  const { dark } = useTheme()
  const phone = !useMediaQuery('(min-width: 640px)')
  const connecting = useConnecting()
  return createPortal(
    <Toaster position={phone && connecting ? 'top-center' : 'bottom-right'} theme={dark ? 'dark' : 'light'} closeButton style={{ zIndex: 2147483647 }} toastOptions={{ className: 'text-[13px]' }} />,
    document.body
  )
}

// Everything the pages need around them. The tests use it too.
export function Providers({ children, client }: { children: React.ReactNode; client?: QueryClient }) {
  const [queryClient] = React.useState(() => client || makeQueryClient())
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        {/* Motion follows the reader's "reduce motion" setting. */}
        <MotionConfig reducedMotion="user">
          <TooltipProvider>
            <UiProvider>
              {children}
              <ThemedToaster />
            </UiProvider>
          </TooltipProvider>
        </MotionConfig>
      </ThemeProvider>
    </QueryClientProvider>
  )
}
