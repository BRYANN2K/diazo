import type { InkBox } from '../../shared/reviewInk'
import type { Camera, Room } from './viewFit'
import { WINDOW_AIR, WINDOW_GAP } from './windowPlace'
import { clampZoom } from './zoomLimits'

/* Going to a comment that was drawn shows the whole drawing, with its pin and with room for
   its thread. The view zooms out when it has to, and never in. */

/** What its thread takes beside it (ThreadWindow.tsx), or under it where the room is narrow. */
const THREAD = { width: 340, height: 240 }
/** half the width of the ink, and a little air */
const LINE = 4
/** the pin (pinBox.ts) is off the top right corner of the ink, over it */
const PIN = 24
/** the least room for a drawing beside its thread; with less, the thread goes under it */
const LEAST_BESIDE = 200

const between = (value: number, least: number, most: number) => Math.min(Math.max(value, least), Math.max(least, most))

/** The camera that shows a drawing, from the zoom one has. It is in the middle of the room
 *  when its thread fits beside it there, else as near to it as the thread leaves. */
export function cameraOnDrawing({ x, y, width, height }: InkBox, room: Room, zoom: number): Camera {
  const around = { width: PIN + 2 * LINE, height: PIN + 2 * LINE }
  const free = { width: room.width - 2 * WINDOW_AIR, height: room.height - 2 * WINDOW_AIR }
  const isBeside = free.width - THREAD.width - WINDOW_GAP - around.width >= LEAST_BESIDE
  const left = {
    width: free.width - (isBeside ? THREAD.width + WINDOW_GAP : 0),
    height: free.height - (isBeside ? 0 : THREAD.height + WINDOW_GAP),
  }
  const to = clampZoom(
    Math.min(
      zoom,
      Math.max(1, left.width - around.width) / Math.max(1, width),
      Math.max(1, left.height - around.height) / Math.max(1, height),
    ),
  )
  const drawn = { width: width * to + around.width, height: height * to + around.height }
  const start = { x: room.left + WINDOW_AIR, y: room.top + WINDOW_AIR }
  const at = {
    x: between(room.left + (room.width - drawn.width) / 2, start.x, start.x + left.width - drawn.width),
    y: between(room.top + (room.height - drawn.height) / 2, start.y, start.y + left.height - drawn.height),
  }
  return { x: at.x + LINE - x * to, y: at.y + PIN + LINE - y * to, zoom: to }
}
