import { create } from 'zustand'
import type { EditorShell } from './editorShell'
import { NO_INSETS, roomIn, type Room, type StageInsets } from './viewFit'

/* The part of the stage nobody covers. The page works it out (editorShell), the
   Stage keeps it here, and whatever aims at "the middle of the view" asks for
   it: the camera, a paste, a new frame, the camera of a film. */

let insets: StageInsets = NO_INSETS

export function setStageInsets(next: StageInsets): void {
  insets = next
}

export function getStageInsets(): StageInsets {
  return insets
}

/** The shell round the stage, for what lies over a frame and has to stay clear of it: none
 *  on a phone, or while the chrome is hidden. */
export const useOpenShell = create<{ shell: EditorShell | null }>(() => ({ shell: null }))

/** The room left of the stage, in stage px. */
export function stageRoom(
  stage: Pick<HTMLElement, 'clientWidth' | 'clientHeight'> | null = document.querySelector<HTMLElement>('.stage'),
): Room {
  /* no stage: nothing should ask then, and the window is the nearest answer */
  const size = stage
    ? { width: stage.clientWidth, height: stage.clientHeight }
    : { width: window.innerWidth, height: window.innerHeight }
  return roomIn(size, insets)
}

/** The middle of that room, in stage px. */
export function stageMiddle(stage?: Pick<HTMLElement, 'clientWidth' | 'clientHeight'> | null) {
  const { left, top, width, height } = stageRoom(stage)
  return { x: left + width / 2, y: top + height / 2 }
}

/** The same point in the window's px, as a pointer would give it. */
export function stageMiddleOnScreen() {
  const box = document.querySelector('.stage')?.getBoundingClientRect()
  const { x, y } = stageMiddle()
  return { x: (box?.left ?? 0) + x, y: (box?.top ?? 0) + y }
}
