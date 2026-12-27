import { create } from 'zustand'
import { isRead, keepReadings, readSliders, type Slider } from '../../shared/sliders'
import type { Frame } from '../../shared/types'
import { nextTask } from './nextTask'
import { useStore } from './store'

/**
 * The sliders of many frames at once. A long HTML takes tens of milliseconds to
 * read, so each frame is read once for each HTML it has, one in a task: nobody
 * waits for fifty of them at a click.
 */

interface Reading {
  html: string
  sliders: readonly Slider[]
}
type Written = Pick<Frame, 'id' | 'html'>

/** By frame. It changes once, when all that was asked for has been read. */
export const useReadings = create<{ read: ReadonlyMap<string, Reading> }>(() => ({ read: new Map() }))

/** The sliders of a frame, or those of its last HTML that was read. Undefined: none was yet. */
export function slidersOf(read: ReadonlyMap<string, Reading>, { id, html }: Written): readonly Slider[] | undefined {
  const last = read.get(id)
  /* a value that was just written has been read on its way: no old value shows in between */
  if (last && last.html !== html && isRead(html)) return readSliders(html).sliders
  return last?.sliders
}

const asked = new Map<string, string>()
let isReading = false

/** Read these frames, those that were not. */
export function readSoon(frames: readonly Written[]) {
  const { read } = useReadings.getState()
  for (const { id, html } of frames) if (read.get(id)?.html !== html) asked.set(id, html)
  if (!asked.size) return
  /* each frame may be on its way to another HTML */
  keepReadings(frames.length * 2)
  if (!isReading) void readAll()
}

async function readAll() {
  isReading = true
  const read = new Map<string, Reading>()
  while (asked.size) {
    await nextTask()
    const [next] = asked
    if (!next) break
    const [id, html] = next
    asked.delete(id)
    read.set(id, { html, sliders: readSliders(html).sliders })
  }
  isReading = false
  if (read.size) useReadings.setState((s) => ({ read: new Map([...s.read, ...read]) }))
}

useStore.subscribe((now, prev) => {
  if (now.canvas?.id === prev.canvas?.id) return
  asked.clear()
  keepReadings(0)
  useReadings.setState({ read: new Map() })
})
