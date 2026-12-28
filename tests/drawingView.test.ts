// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { cameraOnDrawing } from '../src/lib/drawingView'

/** Going to a comment that was drawn: the whole drawing, with room for its thread. */
describe('the view on a drawing', () => {
  const room = { left: 292, top: 48, width: 828, height: 780 }
  const seen = (box: { x: number; y: number; width: number; height: number }, zoom: number, on = room) => {
    const camera = cameraOnDrawing(box, on, zoom)
    const left = camera.x + box.x * camera.zoom
    const top = camera.y + box.y * camera.zoom
    return { zoom: camera.zoom, left, top, right: left + box.width * camera.zoom, bottom: top + box.height * camera.zoom } // prettier-ignore
  }
  const isIn = (at: ReturnType<typeof seen>, on = room) =>
    at.left >= on.left && at.top >= on.top && at.right <= on.left + on.width && at.bottom <= on.top + on.height

  it('keeps the zoom of a small one, in the middle, and never goes closer', () => {
    const at = seen({ x: 5000, y: -300, width: 60, height: 40 }, 0.5)
    expect(at.zoom).toBe(0.5)
    expect(isIn(at)).toBe(true)
    expect(Math.abs((at.left + at.right) / 2 - (room.left + room.width / 2))).toBeLessThan(20)
  })

  it('goes back until a large one is whole, with 340px beside it for the thread', () => {
    for (const box of [
      { x: 0, y: 0, width: 3000, height: 200 },
      { x: -900, y: 40, width: 200, height: 4000 },
    ]) {
      const at = seen(box, 1)
      expect(at.zoom).toBeLessThan(1)
      expect(isIn(at)).toBe(true)
      expect(room.left + room.width - at.right).toBeGreaterThan(340)
    }
  })

  it('leaves the room under it where the page is narrow', () => {
    const phone = { left: 0, top: 60, width: 390, height: 700 }
    const at = seen({ x: 0, y: 0, width: 1200, height: 900 }, 1, phone)
    expect(isIn(at, phone)).toBe(true)
    expect(phone.top + phone.height - at.bottom).toBeGreaterThan(240)
  })
})
