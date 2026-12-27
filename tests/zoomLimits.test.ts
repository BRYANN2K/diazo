import { afterEach, describe, expect, it, vi } from 'vitest'
import { cameraToFollow } from '../src/lib/follow'
import { hasTitleLine } from '../src/lib/titleFit'
import { clampZoom, zoomLimits } from '../src/lib/zoomLimits'

/** A window of this width, as the query of the phone's layout reads it. */
function windowOf(width: number) {
  vi.stubGlobal('window', {
    matchMedia: (query: string) => ({ matches: width <= Number(/max-width: (\d+)px/.exec(query)![1]) }),
  })
}
afterEach(() => vi.unstubAllGlobals())

describe('how far out the canvas goes', () => {
  it('is 2% on a computer, and 8% at 900px and under, as before', () => {
    for (const [width, min] of [
      [1920, 0.02],
      [901, 0.02],
      [900, 0.08],
      [390, 0.08],
    ] as const) {
      windowOf(width)
      expect(zoomLimits(), `${width}`).toEqual({ min, max: 16 })
      expect([clampZoom(0.001), clampZoom(0.5), clampZoom(99)], `${width}`).toEqual([min, 0.5, 16])
    }
  })

  it('is the same while one follows somebody: at 3% on a computer, a phone stops at 8%', () => {
    const leader = { x: 0, y: 0, zoom: 0.03, width: 1200, height: 800 }
    const room = { left: 0, top: 0, width: 1200, height: 800 }
    windowOf(1440)
    expect(cameraToFollow(leader, room).zoom).toBe(0.03)
    windowOf(390)
    expect(cameraToFollow(leader, room).zoom).toBe(0.08)
  })
})

describe('the line over a frame, zoomed far out', () => {
  it('is there for every frame from 8% up', () => {
    expect(hasTitleLine({ width: 40, height: 40 }, 0.08)).toBe(true)
  })

  it('goes with a frame smaller than itself, so that no two of them lie on each other', () => {
    expect(hasTitleLine({ width: 1440, height: 900 }, 0.03)).toBe(true)
    expect(hasTitleLine({ width: 1440, height: 900 }, 0.02)).toBe(false)
    expect(hasTitleLine({ width: 390, height: 844 }, 0.05)).toBe(false)
    /* a long page keeps its line: there is room for it */
    expect(hasTitleLine({ width: 1440, height: 5000 }, 0.02)).toBe(true)
  })
})
