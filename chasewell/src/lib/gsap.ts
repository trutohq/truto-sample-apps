// GSAP, for a few signature moments only (Motion does the small UI
// interactions): the Overview intro, the Connections lines, the Under the
// hood trace and Mark as reminded. Every GSAP animation runs inside
// `whenMotionAllowed`, so none runs under prefers-reduced-motion, and each
// one animates from a hidden or empty state to the final layout, which is
// already in the page: nothing waits for an animation to end.
import { gsap } from 'gsap'
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin'
import { Flip } from 'gsap/Flip'
import { MotionPathPlugin } from 'gsap/MotionPathPlugin'
import { SplitText } from 'gsap/SplitText'
import { useGSAP } from '@gsap/react'

gsap.registerPlugin(useGSAP, DrawSVGPlugin, Flip, MotionPathPlugin, SplitText)

export const MOTION_OK = '(prefers-reduced-motion: no-preference)'

// Runs `setup` only while the reader allows motion; returns the cleanup.
export function whenMotionAllowed(setup: () => void | (() => void)) {
  const mm = gsap.matchMedia()
  mm.add(MOTION_OK, setup)
  return () => mm.revert()
}

export { DrawSVGPlugin, Flip, gsap, MotionPathPlugin, SplitText, useGSAP }
