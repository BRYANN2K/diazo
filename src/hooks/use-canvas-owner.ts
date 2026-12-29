import { useEffect, useState } from 'react'
import { api } from '../lib/api'

/* one question for each canvas: whoever only looks opens one thread after the other */
const owners = new Map<string, Promise<string | undefined>>()

function askOwner(canvasId: string): Promise<string | undefined> {
  const known = owners.get(canvasId)
  if (known) return known
  const asked = api.listMembers(canvasId).then(
    (members) => members.find((m) => m.owner)?.name.trim() || undefined,
    () => {
      /* the next thread asks again */
      owners.delete(canvasId)
      return undefined
    },
  )
  owners.set(canvasId, asked)
  return asked
}

/** The name of whoever owns the canvas, once it is known. */
export function useCanvasOwner(canvasId: string | undefined): string | undefined {
  const [known, setKnown] = useState<{ canvasId: string; name: string | undefined }>()
  useEffect(() => {
    if (!canvasId) return
    let isOver = false
    void askOwner(canvasId).then((name) => !isOver && setKnown({ canvasId, name }))
    return () => {
      isOver = true
    }
  }, [canvasId])
  return known?.canvasId === canvasId ? known?.name : undefined
}
