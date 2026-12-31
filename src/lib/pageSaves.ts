import type { Frame } from '../../shared/types'

/** The saves of one frame's page. */
interface Line {
  /** the one on its way, and those behind it */
  waiting: number
  last: Promise<unknown>
  /** the version the server gave to the last one that landed */
  landed: number
  /** what the room said last while a save waited */
  heard?: { frame: Frame; show: () => void }
}
const lines = new Map<string, Line>()

/** Send the page of a frame once the saves of it before this one have their
 *  answer. Each holds the whole page: the one that lands last is the one that
 *  stays, and two on their way at once can land in any order. */
export function savePage(frameId: string, send: () => Promise<Frame>): Promise<Frame> {
  const line = lines.get(frameId) ?? { waiting: 0, last: Promise.resolve(), landed: 0 }
  lines.set(frameId, line)
  const save = line.waiting ? line.last.then(send) : send()
  line.waiting++
  line.last = save
    .then(
      (saved) => {
        line.landed = saved?.updatedAt ?? line.landed
      },
      () => {},
    )
    .then(() => {
      line.waiting--
      const { heard } = line
      if (line.waiting || !heard) return
      line.heard = undefined
      if (heard.frame.updatedAt >= line.landed) heard.show()
    })
  return save
}

/** Whether the page the room sends is from before a save of ours. While one is
 *  on its way nobody can tell: `show` is called after its answer, when the
 *  room's page is the newer one. */
export function isBeforeOurSave(frame: Frame, show: () => void): boolean {
  const line = lines.get(frame.id)
  if (!line) return false
  if (!line.waiting) return frame.updatedAt < line.landed
  line.heard = { frame, show }
  return true
}
