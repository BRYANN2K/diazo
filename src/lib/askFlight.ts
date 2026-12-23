/**
 * The camera and what an ask draws: its first page gets the camera once, when
 * it appears, so that it streams in on screen and nobody has to go and find it.
 *
 * Each ask has its own watch, on the frames of its own run. The components it
 * makes on the way are not what was asked for: the watch waits for the page
 * they go into, and takes one of them only when the work ends well with
 * nothing else. A store subscription rather than an effect: closing Ask while
 * the agent works must not cancel the flight.
 */
import { canvasPages, COMPONENTS_PAGE, framePageId } from '../../shared/pages'
import { isWorkOver, type Run } from '../../shared/runs'
import type { Canvas, ChatMessage, Frame } from '../../shared/types'
import { api } from './api'
import { useStore } from './store'

/** How long an ask may take to draw something and still get the camera. */
const WATCH_MS = 15 * 60_000

/** The watches under way, by what they watch for. */
const watches = new Map<string, () => void>()

/** The page a flight took the person to: being there is no choice of theirs. */
let broughtTo: string | null = null

/** Whether a frame is on the page a component's main goes to by itself. */
function isPart(canvas: Canvas, frame: Frame): boolean {
  const page = framePageId(canvas, frame)
  return canvasPages(canvas).some(({ id, name }) => id === page && name === COMPONENTS_PAGE)
}

interface WatchOptions {
  /** new to the canvas, and theirs: the images sent with the ask */
  own?: readonly string[]
  /** its last run is over and it is asked again: that one's end does not count */
  again?: boolean
}

function watch(canvasId: string, key: string, isOurs: (run: Run) => boolean, options: WatchOptions = {}) {
  watches.get(key)?.()
  const { canvas: there, activePageId: from } = useStore.getState()
  const known = new Set([...(there?.frames ?? []).map(({ id }) => id), ...(options.own ?? [])])
  let begun = !options.again
  const unsubscribe = useStore.subscribe((s, before) => {
    const { canvas, runs, activePageId } = s
    /* null while a canvas loads: only a different canvas ends the watch, its
       frames are all new here */
    if (!canvas || (canvas === before.canvas && runs === before.runs)) return
    if (canvas.id !== canvasId) return stop()
    const ours = runs.filter(isOurs)
    const over = ours.length > 0 && ours.every(({ state }) => isWorkOver(state))
    begun ||= ours.length > 0 && !over
    const ended = begun && over
    const made = new Set(ours.flatMap(({ frameIds }) => frameIds))
    const arrived = canvas.frames.filter(({ id }) => made.has(id) && !known.has(id))
    const well = ours.some(({ state }) => state === 'needs_review' || state === 'done')
    const next = arrived.find((frame) => !isPart(canvas, frame)) ?? (ended && well ? arrived[0] : undefined)
    if (next || ended) stop()
    if (!next) return
    /* they went to another page meanwhile: they stay there */
    const page = framePageId(canvas, next)
    if (from !== null && activePageId !== from && activePageId !== page && activePageId !== broughtTo) return
    broughtTo = page
    s.requestFlyTo(next.id, { arrives: true })
  })
  const timer = window.setTimeout(stop, WATCH_MS)
  function stop() {
    unsubscribe()
    window.clearTimeout(timer)
    if (watches.get(key) === stop) watches.delete(key)
  }
  watches.set(key, stop)
}

/** An ask was sent, or what it waited for was answered. */
export function watchAsk(canvasId: string, askId: string, options?: WatchOptions) {
  watch(canvasId, askId, ({ chatMessageId }) => chatMessageId === askId, options)
}

/** Ask for the same thing again. */
export function retryAsk({ id, canvasId }: Pick<ChatMessage, 'id' | 'canvasId'>): Promise<unknown> {
  watchAsk(canvasId, id, { again: true })
  return api.retryChatAsk(id)
}

/** Start a plan: the first of its screens gets the camera. */
export async function launchPlan({ id, canvasId }: Pick<ChatMessage, 'id' | 'canvasId'>): Promise<void> {
  const cards = new Set((await api.launchChatPlan(id)).plan?.taskIds)
  watch(canvasId, id, ({ taskId }) => !!taskId && cards.has(taskId))
}

/** For a canvas loaded while the agent works on asks of theirs. */
export function flyToOwnAsk(canvasId: string, meId: string) {
  if (watches.size) return
  const { chat, runs } = useStore.getState()
  const mine = new Set(chat.flatMap(({ id, fromUserId }) => (fromUserId === meId ? [id] : [])))
  for (const { state, chatMessageId } of runs)
    if (chatMessageId && mine.has(chatMessageId) && !isWorkOver(state)) watchAsk(canvasId, chatMessageId)
}
