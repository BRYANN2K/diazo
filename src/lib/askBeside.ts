/**
 * The line that asks right beside what is picked: what it is about, its words, and
 * its requests on their way. It shares nothing with the field of Agent (askField.ts):
 * several requests may be out at once, each starts a conversation of its own, and
 * the camera stays where it is. Where the line stands is besidePlace.ts.
 */
import { nanoid } from 'nanoid'
import { create } from 'zustand'
import { isResidentLimit } from '../components/TeamAllowance'
import { phoneLayout } from '../hooks/use-mobile'
import { ApiError, api, errorMessage, type Allowance } from './api'
import { askContextInput, selectionName } from './askContext'
import { stayHere } from './askField'
import { missingIds, putRequest, usedUp } from './askRequest'
import {
  askTargets,
  byId,
  follow,
  isPicked,
  isSameThing,
  pickedThing,
  type AskThing,
  type ElementThing,
} from './askThing'
import type { BesideSide } from './besidePlace'
import { inspectElement } from './frameBridge'
import { t } from './i18n'
import { elementHtml, elementIdAt } from './layers'
import { posthog } from './posthog'
import { canEditOpenCanvas, useStore } from './store'

/** The words about one thing, and what became of the last try to send them. */
interface Words {
  thing: AskThing
  text: string
  /** why they could not be sent, in one line */
  error: string | null
  /** the request that failed: sent again with the same words, it has the same id, so
   *  it never becomes two when only its answer was lost */
  tried: { id: string; text: string } | null
  /** the id of an element is on its way */
  stamping: Promise<unknown> | null
  /** it can have none: its words are not kept */
  unnamed: boolean
}

export interface BesideLine extends Words {
  /** tells one opening from the next */
  opening: number
  canvasId: string
  /** the thing in words, as the tag has it */
  name: string
  /** the thing was deleted meanwhile */
  gone: boolean
  /** the request on its way that this line waits for */
  sending: string | null
  /** the last time somebody asked for the cursor in it */
  focusAt: number
  /** the id was asked for at the first letter: once is enough until it is sent */
  asked: boolean
}

interface AskBeside {
  line: BesideLine | null
  /** where it stands, and how tall it is: what is above the bar moves up over it */
  side: BesideSide | null
  height: number
}

export const useAskBeside = create<AskBeside>(() => ({ line: null, side: null, height: 0 }))

const BLANK = { error: null, tried: null, stamping: null, unnamed: false } satisfies Partial<Words>

/** What was written and not sent, as long as the page stays open. */
let kept: Words[] = []
/** The requests on their way, with what each is about and its words. */
const flights = new Map<string, Words & { canvasId: string; name: string }>()
let openings = 0
let unwatch: (() => void) | null = null

const lineNow = () => useAskBeside.getState().line
const patch = (change: Partial<BesideLine>) =>
  useAskBeside.setState(({ line }) => (line ? { line: { ...line, ...change } } : {}))

const htmlOf = (frameId: string) => useStore.getState().canvas?.frames.find((frame) => frame.id === frameId)?.html ?? ''
const drawing = (frameId: string) => !!useStore.getState().streams[frameId]
const same = (one: AskThing, other: AskThing) => isSameThing(one, other, htmlOf)

function nameOf(thing: AskThing): string {
  const { canvas } = useStore.getState()
  if (!canvas) return ''
  const { selection, picks } = askTargets(thing, canvas)
  return selection ? selectionName(selection, t) : (picks[0]?.name ?? '')
}

/* ---- open and close ---- */

/** Opens the line on what is picked, or puts the cursor back in the one that is open. */
export function openBeside(): void {
  const s = useStore.getState()
  if (phoneLayout() || !canEditOpenCanvas(s)) return
  if (s.uiHidden) s.toggleUiHidden()
  if (lineNow()) return patch({ focusAt: Date.now() })
  const thing = pickedThing(useStore.getState())
  if (!thing || !s.canvas) return
  const words = takeKept(thing) ?? { thing, text: '', ...BLANK }
  useAskBeside.setState({
    line: {
      ...words,
      thing,
      opening: ++openings,
      canvasId: s.canvas.id,
      name: nameOf(thing),
      gone: false,
      sending: null,
      focusAt: Date.now(),
      asked: false,
    },
  })
  unwatch ??= useStore.subscribe(watch)
  if (words.text) askForId()
}

/** Closes it. What was not sent is kept for the next time on the same thing. */
export function closeBeside(): void {
  const line = lineNow()
  if (!line) return
  unwatch?.()
  unwatch = null
  useAskBeside.setState({ line: null, side: null, height: 0 })
  const flight = line.sending && flights.get(line.sending)
  /* the words are the request's now */
  if (flight) {
    const { thing, stamping, unnamed } = line
    flights.set(line.sending!, { ...flight, thing, stamping, unnamed })
  } else keep(line)
}

function keep({ thing, text, error, tried, stamping, unnamed }: Words): void {
  if (text.trim() && !unnamed) kept.push({ thing, text, error, tried, stamping, unnamed })
}

function takeKept(thing: AskThing): Words | undefined {
  const words = kept.find((one) => same(one.thing, thing))
  if (!words) return undefined
  kept = kept.filter((one) => one !== words)
  /* it had arrived after all, and the room told it since */
  return words.tried?.text === words.text.trim() && hasArrived(words.tried.id) ? undefined : words
}

const hasArrived = (id: string) => useStore.getState().chat.some((line) => line.id === id)

/* ---- what it is about ---- */

type Store = ReturnType<typeof useStore.getState>

/** The canvas changed under an open line: it goes on with its thing wherever that is,
 *  says so when it was deleted, and closes when something else is picked. */
function watch(s: Store, before: Store): void {
  const line = lineNow()
  /* null while a canvas loads */
  if (!line || !s.canvas) return
  if (s.canvas.id !== line.canvasId || s.uiHidden || !canEditOpenCanvas(s)) return closeBeside()
  const moved =
    s.selectedElement !== before.selectedElement ||
    s.selectedIds !== before.selectedIds ||
    s.activePageId !== before.activePageId
  if (s.canvas === before.canvas && s.streams === before.streams && !moved) return

  const now = follow(line.thing, s.canvas, drawing)
  if (!now) {
    if (line.gone) {
      if (s.activePageId !== before.activePageId || (moved && !lostPick(line.thing, s))) closeBeside()
      return
    }
    patch({ gone: true })
    /* the element that has its place now was not picked by anybody */
    if (line.thing.kind === 'element' && isPicked({ ...line.thing, id: null }, s)) s.setSelectedElement(null)
    return
  }
  const { thing } = line
  const shifted = thing.kind === 'element' && now.kind === 'element' && now.selector !== thing.selector
  const wasPicked = !line.gone && isPicked(thing, s)
  if (now !== thing || line.gone) patch({ thing: now, gone: false })
  /* the pick is a place: something came or went before the thing, which is still what
     is picked */
  if (now.kind === 'element' && (line.gone || (shifted && wasPicked && !isPicked(now, s))))
    s.setSelectedElement({ frameId: now.frameId, selector: now.selector })
  else if (!isPicked(now, s)) return closeBeside()
  const name = nameOf(now)
  if (name !== line.name) patch({ name })
}

/** Nothing is picked since the thing went, but the frame it was in. */
function lostPick(thing: AskThing, { selectedElement, selectedIds }: Store): boolean {
  const within = thing.kind === 'element' ? [thing.frameId] : []
  return !selectedElement && selectedIds.every((id) => within.includes(id))
}

/* ---- the words ---- */

export function writeBeside(text: string): void {
  patch({ text, error: null })
  if (text.trim()) askForId()
}

/**
 * The words are filed under the id of the element, asked for at the first letter. Where
 * none can be given, in what a script made or in a frame being drawn, its place serves
 * and the words are not kept. A server out of reach says neither: they are kept by what
 * the element looks like, and the id is asked for again.
 */
function askForId(again = false): void {
  const line = lineNow()
  if (!line || line.stamping || (line.asked && !again) || line.thing.kind !== 'element') return
  const { frameId, selector, id: known } = line.thing
  /* an undo may have brought back the frame from before it was given */
  if (known && elementIdAt(htmlOf(frameId), selector) === known) return
  const stamping: Promise<unknown> = stamp(line.thing).then((id) => {
    const settle = <W extends Words>(words: W): W => {
      if (words.stamping !== stamping || words.thing.kind !== 'element') return words
      return { ...words, stamping: null, unnamed: id === null, thing: id ? { ...words.thing, id } : words.thing }
    }
    kept = kept.map(settle).filter((words) => !words.unnamed)
    for (const [flight, words] of flights) flights.set(flight, settle(words))
    useAskBeside.setState(({ line }) => ({ line: line && settle(line) }))
  })
  patch({ stamping, asked: true })
}

/** Its id; null when it can have none, undefined when nobody knows. */
async function stamp({ frameId, selector }: ElementThing): Promise<string | null | undefined> {
  const live = await inspectElement(frameId, selector)
  const snippet = live?.snippet ?? elementHtml(htmlOf(frameId), selector)?.slice(0, 397).concat('...')
  try {
    return (await api.ensureElementId(frameId, selector, snippet)).elementId
  } catch (err) {
    return err instanceof ApiError && err.status === 409 ? null : undefined
  }
}

/* ---- the send ---- */

/** Sends what the line says. Detached from it: one may leave the line meanwhile, and
 *  ask for something else. */
export async function sendBeside(allowance: Allowance | null): Promise<void> {
  const line = lineNow()
  const text = line?.text.trim()
  if (!line || !text || line.sending || line.gone) return
  const id = line.tried?.text === text ? line.tried.id : nanoid()
  const { canvasId, thing, name, stamping } = line
  stayHere()
  if (hasArrived(id)) return arrived(id)
  flights.set(id, { canvasId, name, thing, text, error: null, tried: { id, text }, stamping, unnamed: line.unnamed })
  patch({ sending: id, error: null })
  try {
    if (await usedUp(allowance)) return failed(id, null)
    /* the line may have been left while the server was asked what is left */
    if (lineNow()?.sending === id) askForId(true)
    await (lineNow()?.sending === id ? lineNow() : flights.get(id))?.stamping
    const about = thingOf(id)
    if (!about) return failed(id, t('ask.besideGone'))
    const { selection, picks } = byId(about.targets, about.id)
    const { runner } = await putRequest(canvasId, { id, text, context: askContextInput(selection, picks, []) })
    posthog.capture('chat_message_sent', {
      attachments: 0,
      scope: selection?.kind ?? 'named',
      runner: runner?.provider ?? 'default',
      thread: 'new',
      suggested: false,
      beside: true,
    })
    arrived(id)
  } catch (err) {
    if (isResidentLimit(err)) return failed(id, null)
    const missing = missingIds(err)
    if (!missing.length) console.error(err)
    failed(id, reason(err, missing, thing))
  } finally {
    /* every meter on screen reads the allowance again */
    useStore.getState().allowanceChanged()
  }
}

/** What the request is about, as it is now; undefined once it was deleted. */
function thingOf(flight: string) {
  const { canvas } = useStore.getState()
  const line = lineNow()
  const words = line?.sending === flight ? line : flights.get(flight)!
  const { canvasId } = flights.get(flight)!
  /* on another canvas since: the server knows what is left of this one */
  const here = canvas?.id === canvasId ? canvas : null
  const thing = here ? follow(words.thing, here, drawing) : words.thing
  if (!thing) return undefined
  const targets = here ? askTargets(thing, here) : elsewhere(thing)
  return { id: thing.kind === 'element' ? thing.id : null, targets }
}

/** The same without the canvas at hand: ids are all that is sent. */
function elsewhere(thing: AskThing): ReturnType<typeof askTargets> {
  if (thing.kind === 'page') return { picks: [{ kind: 'page', id: thing.id, name: '' }] }
  if (thing.kind === 'frames')
    return { selection: { kind: 'frames', frames: thing.ids.map((id) => ({ id, name: '' })) }, picks: [] }
  const { frameId, selector } = thing
  return { selection: { kind: 'element', frameId, selector, label: '', layer: 'box' }, picks: [] }
}

function reason(err: unknown, missing: string[], thing: AskThing): string {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return t('ask.besideOffline')
  if (!missing.length) return errorMessage(err, t('ask.sendFailed'))
  return thing.kind === 'element' && drawing(thing.frameId) ? t('ask.besideDrawing') : t('ask.besideMissing')
}

function arrived(id: string): void {
  flights.delete(id)
  if (lineNow()?.sending !== id && lineNow()?.tried?.id !== id) return
  patch({ sending: null, text: '' })
  leaveBeside()
}

/** `message` null: no task is left, which the wall says. */
function failed(id: string, message: string | null): void {
  const flight = flights.get(id)
  if (!flight) return
  if (hasArrived(id)) return arrived(id)
  flights.delete(id)
  if (message === null) useStore.getState().setLimitWall(true)
  const { thing, text, tried, stamping, unnamed, name } = flight
  const line = lineNow()
  if (line?.sending === id) return patch({ sending: null, error: message, tried })
  /* left meanwhile. What was written about the same thing since comes after it */
  const open = line && same(thing, line.thing) ? line : null
  const since = (open ?? takeKept(thing))?.text.trim() ?? ''
  const words = { text: since ? `${text}\n${since}` : text, error: message, tried }
  if (open) return patch(words)
  keep({ ...words, thing, stamping, unnamed })
  if (message !== null)
    useStore.getState().pushNotice(t(unnamed ? 'ask.besideLeftLost' : 'ask.besideLeftFailed', { name }))
}

/** Closes it and gives the canvas the keyboard. What is picked stays picked. */
export function leaveBeside(): void {
  const focused = document.activeElement
  if (focused instanceof HTMLElement && focused.closest('[data-ask-beside], [data-model-menu], [data-ask]'))
    focused.blur()
  closeBeside()
}

/** The Ask button of the bar. */
export function toggleBeside(): void {
  if (lineNow()) leaveBeside()
  else openBeside()
}

/** For a test, which has one page for all of its cases. */
export function forgetBeside(): void {
  closeBeside()
  kept = []
  flights.clear()
}
