import { create } from 'zustand'
import { isSameValue, readSliders, withSlidersOf, writeSlider, type Slider } from '../../shared/sliders'
import type { Frame } from '../../shared/types'
import { api, ApiError } from './api'
import { requestFrame, sendFrameSliders, setFrameTunes, type SliderTexts } from './frameBridge'
import { useFrameSaves } from './frameSaves'
import { t } from './i18n'
import { useStore } from './store'

/**
 * How the value of a slider is saved: one value at a time, in the HTML as the
 * server has it. The door for whoever pulls one is `sliderEdits.ts`; ⌘Z
 * (`history.ts`) comes here directly.
 *
 * The order for one frame: wait while an agent draws it, then for the text or
 * the style that is still on its way, write the value in the HTML and save it on
 * the condition that nobody changed the frame. If somebody did, the server
 * answers with the newer frame: write the value in that one, and save again.
 */

/** A newer frame is written and saved again this many times at most. */
const MOST_AGAIN = 3
/** An agent's drawing that gets nothing for 30 seconds is closed by the server (`STREAM_IDLE_MS`). */
const DRAWING_IDLE_MS = 32_000
const LOOK_AGAIN_MS = 5_000
/** How long the room may take to say what the server has already answered. */
const ROOM_LATE_MS = 1_500

export interface SliderValue {
  text: string
  /** the account that set it; null when it is the agent's */
  setBy: string | null
}

export interface SliderWrite {
  frameId: string
  variable: string
  /** the slider's name, for a notice */
  name: string
  value: SliderValue
  /** the account that writes it */
  by: string
  /** an older value that ⌘Z gives back, with who had set it */
  back?: boolean
}

/** Why a value was not kept: its slider is gone, it does not take the value any more, or the save failed. */
export type SliderFault = 'gone' | 'refused' | 'failed'
/** How a save ends: nothing when it is done, and `replaced` when a newer value of the same slider goes instead. */
export type SliderEnd = SliderFault | 'replaced' | undefined

/* ---- what the frames show ---- */

/** The value each slider shows and that the frame does not have yet, by frame and by variable. */
export const useShownSliders = create<{ shown: Readonly<Record<string, SliderTexts>> }>(() => ({ shown: {} }))

export function showValue(frameId: string, variable: string, text: string | null) {
  useShownSliders.setState(({ shown }) => {
    const { [variable]: _old, ...rest } = shown[frameId] ?? {}
    const values = text === null ? rest : { ...rest, [variable]: text }
    const { [frameId]: _frame, ...others } = shown
    return { shown: Object.keys(values).length ? { ...others, [frameId]: values } : others }
  })
  setFrameTunes(frameId, useShownSliders.getState().shown[frameId] ?? {})
}

/** The sliders somebody holds now: a save that ends leaves their value alone. */
const held = new Set<string>()
export const sliderKey = (frameId: string, variable: string) => `${frameId} ${variable}`
export function holdSlider(frameId: string, variable: string, isHeld: boolean) {
  if (isHeld) held.add(sliderKey(frameId, variable))
  else held.delete(sliderKey(frameId, variable))
}

/* ---- one value in the HTML ---- */

export function sliderIn(html: string, variable: string): Slider | undefined {
  return readSliders(html).sliders.find((slider) => slider.variable === variable)
}

/** The value to write and whose it is, for the slider as it is now. The value the agent left is the agent's. */
function valueFor(slider: Slider, { value, by, back }: SliderWrite): SliderValue {
  const isLeft = slider.left !== null && isSameValue(slider, value.text, slider.left)
  if (value.setBy === null && !isLeft) return { text: value.text, setBy: by }
  if (!back && isLeft) return { text: slider.left!, setBy: null }
  return value
}

/** The HTML with this value, or why it does not go in. */
function withValue(html: string, write: SliderWrite): string | Extract<SliderFault, 'gone' | 'refused'> {
  const slider = sliderIn(html, write.variable)
  if (!slider) return 'gone'
  const { text, setBy } = valueFor(slider, write)
  return writeSlider(html, write.variable, text, { setBy }) ?? 'refused'
}
/** Whether the HTML has this value as we write it: 16.0 when the agent had left 16.0, and one keeps 16. */
function holdsOurs(html: string, write: SliderWrite): boolean {
  const slider = sliderIn(html, write.variable)
  if (!slider) return false
  const { text, setBy } = valueFor(slider, write)
  return isSameValue(slider, slider.text, text) && slider.setBy === setBy
}
const isFault = (written: string): written is SliderFault => written === 'gone' || written === 'refused'

/* ---- saving ---- */

interface Pending extends SliderWrite {
  /** the frame's HTML from before this value was put in the local copy */
  prior: string | null
  end: (end: SliderEnd) => void
  /** it waits for an agent to finish */
  park: () => void
}

interface Work {
  frameId: string
  canvasId: string | undefined
  waiting: Map<string, Pending>
  sending: Pending[]
}

const works = new Map<string, Work>()

const openFrame = (frameId: string) => useStore.getState().canvas?.frames.find((frame) => frame.id === frameId)
const isOpen = (work: Work) => useStore.getState().canvas?.id === work.canvasId
const isDrawn = (work: Work) => isOpen(work) && work.frameId in useStore.getState().streams

/** The value of this slider that is on its way to the server. */
export function pendingValue(frameId: string, variable: string): SliderValue | undefined {
  const work = works.get(frameId)
  return (work?.waiting.get(variable) ?? work?.sending.find((one) => one.variable === variable))?.value
}

export interface SliderSaves {
  /** each value is saved, given up, or waits for an agent to finish */
  settled: Promise<unknown>
  /** the end of each, in the order they came; a notice has said what went wrong */
  ends: Promise<SliderEnd>[]
}

/** Save these values. They show at once, and until the frame has them. */
export function saveSliders(writes: readonly SliderWrite[]): SliderSaves {
  const saves = writes.map(saveSlider)
  const ends = saves.map((save) => save.end)
  void Promise.all(ends).then((all) => {
    const [first] = all.flatMap((end, at) =>
      end && end !== 'replaced' ? [{ name: writes[at]!.name, fault: end }] : [],
    )
    if (first) sayFault(first.name, first.fault)
  })
  return { settled: Promise.all(saves.map((save) => save.settled)), ends }
}

function sayFault(name: string, fault: SliderFault) {
  const words = { gone: 'stage.sliderGone', refused: 'stage.sliderRefused', failed: 'stage.sliderFailed' } as const
  useStore.getState().pushNotice(t(words[fault], { name }))
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => (resolve = settle))
  return { promise, resolve }
}

function saveSlider(write: SliderWrite): { settled: Promise<unknown>; end: Promise<SliderEnd> } {
  const { frameId, variable } = write
  let work = works.get(frameId)
  const isNew = !work
  if (!work) {
    work = { frameId, canvasId: useStore.getState().canvas?.id, waiting: new Map(), sending: [] }
    works.set(frameId, work)
  }
  const parked = deferred<void>()
  const ended = deferred<SliderEnd>()
  const older = work.waiting.get(variable) ?? work.sending.find((one) => one.variable === variable)
  const pending: Pending = { ...write, prior: older?.prior ?? null, end: ended.resolve, park: parked.resolve }
  work.waiting.get(variable)?.end('replaced')
  work.waiting.set(variable, pending)

  const showed = useShownSliders.getState().shown[frameId]?.[variable] === write.value.text
  showValue(frameId, variable, write.value.text)
  if (isDrawn(work)) pending.park()
  else putInLocalCopy(pending, showed ? [variable] : [])
  if (isNew) void run(work)
  return { settled: Promise.race([parked.promise, ended.promise]), end: ended.promise }
}

/** The page and the live document have the value before the server does, so a text saved meanwhile has it too. */
function putInLocalCopy(pending: Pending, heard: string[]) {
  const frame = openFrame(pending.frameId)
  if (!frame || frame.htmlDeferred) return
  const html = withValue(frame.html, pending)
  if (isFault(html)) return
  pending.prior ??= frame.html
  if (html !== frame.html) useStore.getState().patchFrameLocal(frame.id, { html })
  void sendFrameSliders(frame.id, html, heard)
}

async function run(work: Work) {
  while (work.waiting.size) {
    if (isDrawn(work)) {
      for (const pending of work.waiting.values()) pending.park()
      await drawingOver(work)
      continue
    }
    await ownEditsSaved(work.frameId)
    if (isDrawn(work)) continue
    const batch = [...work.waiting.values()]
    work.waiting.clear()
    work.sending = batch
    const saved = await save(work, batch).catch((error: unknown): Saved => {
      console.error('saving a slider failed', error)
      return { faults: new Map(batch.map((pending) => [pending, 'failed'])) }
    })
    work.sending = []
    if (saved === 'drawn') {
      /* a newer value of the same slider has taken its place meanwhile */
      const newer = new Map(work.waiting)
      work.waiting.clear()
      for (const pending of batch)
        if (newer.has(pending.variable)) pending.end('replaced')
        else work.waiting.set(pending.variable, pending)
      for (const [variable, pending] of newer) work.waiting.set(variable, pending)
      continue
    }
    for (const pending of batch) await finish(work, pending, saved)
  }
  works.delete(work.frameId)
}

/** What a browser lets a page send while it closes, in bytes, with room for the rest of the request. */
const MOST_LEAVING = 60_000

/** Whether the frame is short enough to be sent while the page closes. */
export function canLeave(frameId: string): boolean {
  return new Blob([JSON.stringify(openFrame(frameId)?.html ?? '')]).size < MOST_LEAVING
}

/** The page closes: each value leaves in the frame as this page has it, and nobody waits for the answer.
 *  A frame that an agent draws is not whole here, so nothing of it is sent. */
export function sendLeavingSliders(values: readonly { frameId: string; variable: string; text: string }[], by: string) {
  for (const { frameId, variable, text } of values) {
    const frame = openFrame(frameId)
    if (!frame || frame.htmlDeferred || frameId in useStore.getState().streams) continue
    const html = withValue(frame.html, { frameId, variable, name: variable, by, value: { text, setBy: by } })
    if (isFault(html) || html === frame.html) continue
    void api.updateFrame(frameId, { html }, frame.updatedAt, { keepalive: true }).catch(console.error)
  }
}

/** A style that has not left the frame yet leaves now, and every save of this frame ends before ours starts. */
async function ownEditsSaved(frameId: string) {
  await requestFrame(frameId, 'doop:settle', {})
  await new Promise<void>((resolve) => {
    const isDone = () => !useFrameSaves.getState().pending[frameId]
    if (isDone()) return resolve()
    const stop = useFrameSaves.subscribe(() => {
      if (!isDone()) return
      stop()
      resolve()
    })
  })
}

type Saved = 'drawn' | { faults: ReadonlyMap<Pending, SliderFault>; frame?: Frame }

async function save(work: Work, batch: Pending[]): Promise<Saved> {
  let frame = localFrame(work)
  /* what the page holds has our value already, and is not the server's word */
  let isServers = false
  if (!frame) {
    frame = await api.frame(work.frameId)
    isServers = true
    await roomKnows(work, frame)
    if (isDrawn(work)) return 'drawn'
  }
  for (let again = 0; ; again++) {
    const faults = new Map<Pending, SliderFault>()
    let html = frame.html
    for (const pending of batch) {
      const written = withValue(html, pending)
      if (isFault(written)) faults.set(pending, written)
      else html = written
    }
    if (faults.size === batch.length || (isServers && html === frame.html)) return { faults, frame }
    try {
      const saved = await api.updateFrame(work.frameId, { html }, frame.updatedAt)
      useStore.getState().forgetDrawn(work.frameId)
      return { faults, frame: saved }
    } catch (error) {
      const newer = error instanceof ApiError && error.status === 409 ? (error.body.frame as Frame | undefined) : null
      if (!newer || again === MOST_AGAIN) return { faults: new Map(batch.map((pending) => [pending, 'failed'])) }
      frame = newer
      isServers = true
      for (const pending of batch) if (isFault(withValue(newer.html, pending))) takeBack(work, pending)
      await roomKnows(work, newer)
      if (isDrawn(work)) return 'drawn'
    }
  }
}

/** The frame as this page has it, when that is the whole of what is saved. */
function localFrame({ frameId }: Work): Frame | undefined {
  const frame = openFrame(frameId)
  return frame?.htmlDeferred || frameId in useStore.getState().drawnFrames ? undefined : frame
}

/** The room says that an agent draws a frame before it says the frame has changed. Once this page
 *  has the frame that the server answered with, it knows whether that one is being drawn. */
function roomKnows(work: Work, frame: Frame): Promise<void> {
  return storeSays(() => {
    const local = isOpen(work) ? openFrame(work.frameId) : undefined
    return !local || local.updatedAt >= frame.updatedAt
  }, ROOM_LATE_MS)
}

/** Resolves once `isSo`, read after the whole message that changed the store. */
function storeSays(isSo: () => boolean, atMost?: number): Promise<void> {
  if (isSo()) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      stop()
      clearTimeout(timer)
      resolve()
    }
    const stop = useStore.subscribe(() => queueMicrotask(() => isSo() && done()))
    const timer = atMost === undefined ? undefined : setTimeout(done, atMost)
  })
}

/** Resolves once no agent draws the frame, also when its canvas is left meanwhile. */
async function drawingOver(work: Work) {
  await storeSays(() => !isDrawn(work))
  /* the room of a canvas one has left says nothing: the drawing is over once it stops growing */
  let last: number | undefined
  let since = Date.now()
  while (!isOpen(work) && Date.now() - since < DRAWING_IDLE_MS) {
    const frame = await api.frame(work.frameId).catch(() => null)
    if (!frame) return
    if (frame.updatedAt !== last) {
      last = frame.updatedAt
      since = Date.now()
    }
    await storeSays(() => isOpen(work), LOOK_AGAIN_MS)
  }
}

/** A refused value leaves the page's copy and the live document, or the next text saved would write it.
 *  Each by itself: while a text is open the document is an older one, and may still have a slider that
 *  the page's copy has no more. A newer value of the same slider has taken its place in both. */
function takeBack(work: Work, pending: Pending) {
  const { frameId, variable, prior } = pending
  work.sending = work.sending.filter((one) => one !== pending)
  const local = isOpen(work) ? openFrame(frameId) : undefined
  if (!local || prior === null || work.waiting.has(variable)) return
  void sendFrameSliders(frameId, prior, [], variable)
  const isOurs = !isDrawn(work) && holdsOurs(local.html, pending)
  const html = isOurs ? withSlidersOf(local.html, prior, variable) : local.html
  if (isOurs) useStore.getState().patchFrameLocal(frameId, { html })
  /* where the page's copy has the slider, it has the last word */
  void sendFrameSliders(frameId, html, [], variable)
}

/** The frame of the server after a value was refused, with every text and style of this page in it:
 *  the answer to our save may be older than these. Null when it cannot be read. */
async function serverFrame(work: Work, answered?: Frame): Promise<Frame | null> {
  for (;;) {
    await ownEditsSaved(work.frameId)
    const html = openFrame(work.frameId)?.html
    const frame = await api.frame(work.frameId).catch(() => null)
    if (frame && frame.updatedAt !== answered?.updatedAt) await roomKnows(work, frame)
    const isEdited = !!useFrameSaves.getState().pending[work.frameId] || openFrame(work.frameId)?.html !== html
    if (!frame || !isEdited || !isOpen(work)) return frame
  }
}

/** Saved or not, the frame ends up showing what is saved. */
async function finish(work: Work, pending: Pending, { faults, frame }: Exclude<Saved, 'drawn'>) {
  const { frameId, variable } = pending
  const refusal = faults.get(pending)
  const newer = work.waiting.get(variable)
  if (newer) {
    if (!refusal && frame) newer.prior = frame.html
    return pending.end(refusal && 'replaced')
  }
  if (refusal) takeBack(work, pending)
  const truth = refusal ? await serverFrame(work, frame) : frame!
  /* a text that left before the refusal had the value in it: then it is saved after all */
  const fault = refusal && truth && holdsOurs(truth.html, pending) ? undefined : refusal
  const local = isOpen(work) && !isDrawn(work) ? openFrame(frameId) : undefined
  /* the room may be ahead of this answer: then the page has the last word already */
  if (local && truth && !local.htmlDeferred && local.updatedAt <= truth.updatedAt) {
    /* the slider may be another one there, or none: the page takes that frame, told by the room or not */
    const isBehind = refusal && local.updatedAt < truth.updatedAt
    const html = isBehind ? truth.html : withSlidersOf(local.html, truth.html, variable)
    if (html !== local.html) useStore.getState().patchFrameLocal(frameId, { html })
  }
  /* no flash: the document holds the saved value before the one that shows leaves */
  const shown = openFrame(frameId)
  if (shown && !shown.htmlDeferred && !isDrawn(work)) void sendFrameSliders(frameId, shown.html)
  if (!held.has(sliderKey(frameId, variable)) && !work.waiting.has(variable)) showValue(frameId, variable, null)
  pending.end(fault)
}

/** The HTML of a text or a style edited in the frame, with the values its sliders have now: the
 *  document may not have heard yet of one that was just kept, here or by somebody else. */
export function withKeptSliders(frameId: string, edited: string): string {
  const frame = openFrame(frameId)
  const work = works.get(frameId)
  const before = frame && !frame.htmlDeferred ? withSlidersOf(edited, frame.html) : edited
  let html = before
  if (!work || isDrawn(work)) return html
  for (const pending of [...work.sending, ...work.waiting.values()]) {
    const written = withValue(html, pending)
    if (isFault(written)) continue
    /* the page and the document have the value from this text on */
    pending.prior ??= before
    html = written
  }
  return html
}
