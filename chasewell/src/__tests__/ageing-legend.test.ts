// @vitest-environment node
// The ageing legend: each item starts under its own segment, moved only as far
// as its neighbours need, and falls back to the grid when the items do not fit.
import { describe, expect, test } from 'vitest'
import { legendPositions } from '@/pages/Overview'

describe('legendPositions', () => {
  test('wide segments: each item starts exactly at its segment', () => {
    expect(legendPositions([0, 250, 500, 750], [100, 100, 100, 100], 1000)).toEqual([0, 250, 500, 750])
  })

  test('a narrow first segment moves only the next item, by what the first one needs', () => {
    // The demo at 1280px: the first segment is 80px wide, its legend item 110px.
    expect(legendPositions([0, 80, 252, 525], [110, 110, 110, 110], 1000)).toEqual([0, 126, 252, 525])
  })

  test('the last items move back left so they stay inside the bar', () => {
    expect(legendPositions([0, 300, 900, 960], [100, 100, 100, 100], 1000)).toEqual([0, 300, 784, 900])
  })

  test('items never overlap, whatever the segments', () => {
    const widths = [120, 90, 130, 100]
    const lefts = legendPositions([0, 5, 10, 15], widths, 800)!
    for (let i = 1; i < lefts.length; i++) expect(lefts[i]).toBeGreaterThanOrEqual(lefts[i - 1] + widths[i - 1] + 16)
    expect(lefts.at(-1)! + widths.at(-1)!).toBeLessThanOrEqual(800)
  })

  test('falls back to the grid when the items do not fit, or before layout', () => {
    expect(legendPositions([0, 100, 200, 300], [150, 150, 150, 150], 600)).toBeNull()
    expect(legendPositions([0, 0, 0, 0], [0, 0, 0, 0], 0)).toBeNull()
  })
})
