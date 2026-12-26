import { stageRoom } from '../stageRoom'
import type { Viewport } from '../store'
import type { Room } from '../viewFit'
import type { CameraState, Composition } from './contract'

/* The film's camera on the editor's stage. A composition camera is a world
   point at the centre of a `width × height` shot and a zoom in output px per
   world px; the stage shows that shot fitted into the part of the stage the
   chrome leaves open (the bar, the side panels and the timeline itself).
   Rotation has no stage equivalent and is left to the render. */

/** the open part of the stage; null when there is no stage to look through */
export function stageBox(): Room | null {
  const stage = document.querySelector<HTMLElement>('.stage')
  if (!stage) return null
  const room = stageRoom(stage)
  return { ...room, width: Math.max(160, room.width), height: Math.max(120, room.height) }
}

function fit(comp: Composition, box: Room) {
  return Math.min(box.width / comp.width, box.height / comp.height)
}

export function cameraToViewport(camera: CameraState, comp: Composition, box: Room): Viewport {
  const zoom = fit(comp, box) * camera.zoom
  return {
    x: box.left + box.width / 2 - camera.x * zoom,
    y: box.top + box.height / 2 - camera.y * zoom,
    zoom,
  }
}

export function viewportToCamera(viewport: Viewport, comp: Composition, box: Room): CameraState {
  const zoom = viewport.zoom / fit(comp, box)
  return {
    x: (box.left + box.width / 2 - viewport.x) / viewport.zoom,
    y: (box.top + box.height / 2 - viewport.y) / viewport.zoom,
    zoom,
    rotation: 0,
  }
}
