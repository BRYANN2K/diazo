import { create } from 'zustand'
import { frameShows } from './frameBridge'
import { useStore } from './store'

/**
 * A frame shown as a picture has no document to ask. What was just drawn or clicked on it
 * makes it live meanwhile (use-frame-lods.ts), and asks it once it shows its design.
 */
export const useWokenFrames = create<{ ids: readonly string[] }>(() => ({ ids: [] }))

/** How long a frame has to wake and answer. A later answer changes nothing. */
export const WAKE_MS = 3_000

/** What `ask` gets from the frame once it is live; null when nothing came in time. */
export async function askAwake<T>(frameId: string, ask: () => Promise<T>): Promise<T | null> {
  useWokenFrames.setState(({ ids }) => ({ ids: [...ids, frameId] }))
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => (timer = setTimeout(resolve, WAKE_MS, null)))
  const answered = async () => {
    const frame = useStore.getState().canvas?.frames.find((f) => f.id === frameId)
    if (!frame || frame.htmlDeferred || !(await frameShows(frameId, frame.html, WAKE_MS))) return null
    return ask()
  }
  try {
    return await Promise.race([answered(), late])
  } finally {
    clearTimeout(timer)
    useWokenFrames.setState(({ ids }) => {
      /* one of each: another may still wait for the same frame */
      const at = ids.indexOf(frameId)
      return { ids: ids.filter((_, i) => i !== at) }
    })
  }
}
