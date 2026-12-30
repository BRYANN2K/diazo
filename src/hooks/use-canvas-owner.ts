import { useEffect, useState } from 'react'
import { api, type CanvasMember } from '../lib/api'

/* one question for each canvas: whoever only looks opens one thread after the other */
const members = new Map<string, Promise<readonly CanvasMember[]>>()
const NOBODY: readonly CanvasMember[] = []

function askMembers(canvasId: string): Promise<readonly CanvasMember[]> {
  const known = members.get(canvasId)
  if (known) return known
  const asked = api.listMembers(canvasId).then(
    /* it is read while a thread is drawn: a wrong answer must not take the screen with it */
    (list) => (Array.isArray(list) ? list : NOBODY),
    () => {
      /* the next thread asks again */
      members.delete(canvasId)
      return NOBODY
    },
  )
  members.set(canvasId, asked)
  return asked
}

/** The owner and the people invited, once they are known: what somebody who can only look
 *  may read of the people of a canvas. */
export function useCanvasMembers(canvasId: string | undefined): readonly CanvasMember[] {
  const [known, setKnown] = useState<{ canvasId: string; list: readonly CanvasMember[] }>()
  useEffect(() => {
    if (!canvasId) return
    let isOver = false
    void askMembers(canvasId).then((list) => !isOver && setKnown({ canvasId, list }))
    return () => {
      isOver = true
    }
  }, [canvasId])
  return known?.canvasId === canvasId ? (known?.list ?? NOBODY) : NOBODY
}

/** The name of whoever owns the canvas, once it is known. */
export const useCanvasOwner = (canvasId: string | undefined): string | undefined =>
  useCanvasMembers(canvasId)
    .find((member) => member.owner)
    ?.name.trim() || undefined
