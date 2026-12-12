import * as React from 'react'
import { Check } from 'lucide-react'
import { gsap, useGSAP, whenMotionAllowed } from '@/lib/gsap'
import { wasJustReminded } from '@/lib/remind'
import { cn } from '@/lib/utils'

// The "reminded" tick. Right after Mark as reminded it draws itself; a tick
// for an earlier reminder is shown as it is.
export function DrawnCheck({ customerId, className }: { customerId: string; className?: string }) {
  const ref = React.useRef<SVGSVGElement>(null)
  const [play] = React.useState(() => wasJustReminded(customerId))
  useGSAP(
    () => {
      if (!play) return
      return whenMotionAllowed(() => {
        gsap.from(ref.current!.querySelectorAll('path'), { drawSVG: '0%', duration: 0.4, ease: 'power2.out' })
      })
    },
    { dependencies: [play] }
  )
  return <Check ref={ref} className={cn('text-primary', className)} />
}
