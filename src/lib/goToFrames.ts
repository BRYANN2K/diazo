import { framePageId } from '../../shared/pages'
import { useStore } from './store'
import { runViewCommand } from './viewMenu'

/** Selects frames and brings them into view: flies to one, fits several.
 *  Frames of several pages show the last one's page. */
export function goToFrames(frameIds: readonly string[]) {
  const s = useStore.getState()
  const { canvas } = s
  const frames = canvas?.frames.filter((frame) => frameIds.includes(frame.id)) ?? []
  const last = frames.find((frame) => frame.id === frameIds.at(-1)) ?? frames.at(-1)
  if (!canvas || !last) return
  const page = framePageId(canvas, last)
  const together = frames.filter((frame) => framePageId(canvas, frame) === page)
  if (together.length < 2) {
    s.select(last.id)
    s.requestFlyTo(last.id)
    return
  }
  s.selectMany([...together.filter((frame) => frame.id !== last.id), last].map((frame) => frame.id))
  /* a page just switched to fits itself first */
  requestAnimationFrame(() => requestAnimationFrame(() => runViewCommand('zoom-selection')))
}
