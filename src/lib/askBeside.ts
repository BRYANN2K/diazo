/**
 * The line that asks right beside what is picked: what it is about, its words, and
 * its requests on their way. Its names, pictures and lists are changed by the same
 * functions as those of Agent (askExtras.ts), and its state is its own: several requests
 * may be out at once, each starts a conversation of its own, and the camera stays where
 * it is. Where the line stands is besidePlace.ts, what the browser keeps of its words
 * besideDrafts.ts.
 */
import { nanoid } from 'nanoid'
import { create } from 'zustand'
import { MAX_ATTACHMENTS } from '../../shared/askContext'
import type { Canvas } from '../../shared/types'
import { isResidentLimit } from '../components/TeamAllowance'
import { phoneLayout } from '../hooks/use-mobile'
import { ApiError, api, errorMessage, type Allowance } from './api'
import { askContextInput, selectionName, type AskPick } from './askContext'
import {
  NO_EXTRAS,
  PICK_ROOM,
  releaseImages,
  uploadImages,
  withFrame,
  withImages,
  withPick,
  withoutImage,
  withoutMissing,
  withoutPick,
  type AskAttachment,
  type AskExtras,
  type PickRoom,
} from './askExtras'
import { showAskedBeside, stayHere, takeTurn } from './askField'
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
import { clearBesideDraft, readBesideDraft, writeBesideDraft, type BesideDraft } from './besideDrafts'
import type { BesideSide } from './besidePlace'
import { inspectElement } from './frameBridge'
import { t } from './i18n'
import { elementHtml, elementIdAt } from './layers'
import { closeWindow, mayWrite, useMarkWindow } from './markWindow'
import { closeThread, useOpenThread } from './openThread'
import { wordsOwner } from './parkedWords'
import { posthog } from './posthog'
import { canEditOpenCanvas, useStore } from './store'

/** The words about one thing, what goes with them, and what became of the last try to
 *  send them. */
interface Words extends AskExtras {
  /** the account that wrote them */
  owner: string | null
  canvasId: string
  thing: AskThing
  text: string
  /** when the last letter was typed */
  at: number
  /** how many pictures a reload took from them */
  lost: number
  /** why they could not be sent, in one line */
  error: string | null
  /** the request that failed: sent again with the same words, names and pictures, it has
   *  the same id, so it never becomes two when only its answer was lost */
  tried: BesideDraft['tried']
  /** the id of an element is on its way */
  stamping: Promise<unknown> | null
  /** it can have none: its words are not kept */
  unnamed: boolean
}

export interface BesideLine extends Words {
  /** tells one opening from the next */
  opening: number
  /** the words were there when it opened, and nobody typed since */
  back: boolean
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
  /** somebody opened it in this browser once: nobody has to be told of it any more */
  known: boolean
}

const KNOWN_KEY = 'doop:beside-opened'
const isKnown = () => {
  try {
    return localStorage.getItem(KNOWN_KEY) !== null
  } catch {
    return false
  }
}

export const useAskBeside = create<AskBeside>(() => ({ line: null, side: null, height: 0, known: isKnown() }))

/* opened in another tab */
if (typeof window !== 'undefined')
  window.addEventListener('storage', ({ key }) => {
    if (key === KNOWN_KEY && isKnown()) useAskBeside.setState({ known: true })
  })

function setKnown(): void {
  if (useAskBeside.getState().known) return
  useAskBeside.setState({ known: true })
  try {
    localStorage.setItem(KNOWN_KEY, '1')
  } catch {
    /* blocked storage: known as long as the page stays open */
  }
}

const BLANK = {
  ...{ text: '', at: 0, lost: 0, error: null, tried: null, stamping: null, unnamed: false },
  ...NO_EXTRAS,
} satisfies Partial<Words>

/** What was written and not sent, as long as the page stays open: also the pictures, and
 *  the words about an element that could not be given its id. */
let kept: Words[] = []
/** The requests on their way, with what each is about, its words, and its place among all that were sent. */
const flights = new Map<string, Words & { name: string; turn: number }>()
let openings = 0
let unwatch: (() => void) | null = null

const lineNow = () => useAskBeside.getState().line
const patch = (change: Partial<BesideLine>) =>
  useAskBeside.setState(({ line }) => (line ? { line: { ...line, ...change } } : {}))

const htmlOf = (frameId: string) => useStore.getState().canvas?.frames.find((frame) => frame.id === frameId)?.html ?? ''
const drawing = (frameId: string) => !!useStore.getState().streams[frameId]
const same = (one: AskThing, other: AskThing) => isSameThing(one, other, htmlOf)

/** The thing in words. One request carries so many frames, and those named with `@` go
 *  first: it says how many of what is picked still go. */
export function besideName(thing: AskThing, canvas: Canvas | null, named: readonly AskPick[] = []): string {
  if (!canvas) return ''
  const { selection, picks } = askTargets(thing, canvas)
  if (!selection) return picks[0]?.name ?? ''
  const others =
    thing.kind === 'frames' ? named.filter(({ kind, id }) => kind === 'frame' && !thing.ids.includes(id)) : []
  return selectionName(selection, t, PICK_ROOM.frame - others.length)
}

/** What it is about always goes: names leave one place for it. */
function pickRoom(thing: AskThing): PickRoom {
  return {
    frame: PICK_ROOM.frame - (thing.kind === 'frames' ? 1 : 0),
    page: PICK_ROOM.page - (thing.kind === 'page' ? 1 : 0),
  }
}

/* ---- open and close ---- */

/** Opens the line on what is picked, or puts the cursor back in the one that is open. The
 *  window for two words and the thread stand at the same place, so they close. Words that
 *  are not saved keep their window, and then nothing else opens. */
export function openBeside(): void {
  const s = useStore.getState()
  if (phoneLayout() || !canEditOpenCanvas(s)) return
  if (s.uiHidden) s.toggleUiHidden()
  if (lineNow()) return focusBeside()
  const thing = pickedThing(useStore.getState())
  if (!thing || !s.canvas) return
  if (!closeWindow()) {
    mayWrite()
    return
  }
  closeThread()
  setKnown()
  const canvasId = s.canvas.id
  const words = takeKept(canvasId, thing) ?? { ...BLANK, owner: wordsOwner(), canvasId, thing }
  useAskBeside.setState({
    line: {
      ...words,
      thing,
      opening: ++openings,
      back: !!words.text.trim(),
      name: besideName(thing, s.canvas, words.picks),
      gone: false,
      sending: null,
      focusAt: Date.now(),
      asked: false,
    },
  })
  unwatch ??= useStore.subscribe(watch)
  if (words.text) askForId()
}

/** Puts the cursor in the line that is open. */
export const focusBeside = () => patch({ focusAt: Date.now() })

/* a thread or the window for two words takes the place of the line */
useOpenThread.subscribe(({ id }) => {
  if (id !== null) closeBeside()
})
useMarkWindow.subscribe(({ open }) => {
  if (open) closeBeside()
})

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
    const { thing, stamping, unnamed, attachments } = line
    flights.set(line.sending!, { ...flight, thing, stamping, unnamed, attachments })
  } else keep(line)
}

const isEmpty = ({ text, picks, attachments }: Pick<Words, 'text' | 'picks' | 'attachments'>) =>
  !text.trim() && !picks.length && !attachments.length

function keep(words: Words): void {
  if (isEmpty(words) || words.unnamed || words.owner !== wordsOwner()) return releaseImages(words.attachments)
  const { owner, canvasId, thing, text, at, lost, error, tried, stamping, unnamed, picks, attachments } = words
  kept.push({
    ...{ owner, canvasId, thing, text, at, lost, error, tried, stamping, unnamed, picks, attachments },
    attachError: null,
  })
}

/** The words about this thing: those of this page, or of the browser when they are newer,
 *  from before a reload or from another tab. */
function takeKept(canvasId: string, thing: AskThing): Words | undefined {
  /* what another account wrote is nobody's here */
  const mine = kept.filter(({ owner }) => owner === wordsOwner())
  const held = mine.find((one) => one.canvasId === canvasId && same(one.thing, thing))
  kept = mine.filter((one) => one !== held)
  const draft = readBesideDraft(canvasId, thing)
  /* they are on their way: the browser keeps them until they are there */
  const stored = draft && !(draft.tried && isSentAs(draft, draft.tried) && flights.has(draft.tried.id)) ? draft : null
  const words: Words | undefined =
    stored && (!held || stored.at > held.at)
      ? {
          ...(held ?? { ...BLANK, owner: wordsOwner(), canvasId, thing }),
          ...{ text: stored.text, at: stored.at, picks: stored.picks, tried: stored.tried, error: null },
          lost: held?.attachments.length ? 0 : stored.pictures,
        }
      : held
  if (!words?.tried || !isSentAs(words, words.tried) || !hasArrived(words.tried.id)) return words
  /* it had arrived after all, and the room told it since */
  clearBesideDraft(canvasId, thing)
  releaseImages(words.attachments)
  return undefined
}

/** Whether these are the words that this request was tried with. */
const isSentAs = ({ text }: Pick<Words, 'text'>, tried: { text: string }) => tried.text === text.trim()

/** The browser has the words from now on, but for the pictures. */
function park({ owner, canvasId, thing, text, at, picks, tried, attachments, lost, unnamed }: Words): void {
  if (unnamed || owner !== wordsOwner()) return
  writeBesideDraft(canvasId, thing, { text, at, picks, tried, pictures: attachments.length || lost })
}

function parkLine(): void {
  const line = lineNow()
  if (line) park(line)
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
  rename()
}

function rename(): void {
  const line = lineNow()
  const name = line && besideName(line.thing, useStore.getState().canvas, line.picks)
  if (line && name !== line.name) patch({ name: name! })
}

/** Nothing is picked since the thing went, but the frame it was in. */
function lostPick(thing: AskThing, { selectedElement, selectedIds }: Store): boolean {
  const within = thing.kind === 'element' ? [thing.frameId] : []
  return !selectedElement && selectedIds.every((id) => within.includes(id))
}

/* ---- the words ---- */

export function writeBeside(text: string): void {
  patch({ text, error: null, back: false, at: Date.now() })
  if (text.trim()) askForId()
  parkLine()
}

/** What goes with the words changed. */
function changeExtras(change: Partial<AskExtras>): void {
  patch({ error: null, ...change })
  rename()
  parkLine()
}

/** Names a frame or a page beside the thing. */
export function pickBeside(pick: AskPick): void {
  const line = lineNow()
  if (line) changeExtras({ picks: withPick(line.picks, pick, pickRoom(line.thing)) })
}

export function dropBesidePick(pick: AskPick): void {
  const line = lineNow()
  if (line) changeExtras({ picks: withoutPick(line.picks, pick) })
}

export function attachBeside(files: Iterable<File>): void {
  const line = lineNow()
  const all = [...files]
  if (!line || line.sending || !all.length) return
  changeExtras(withImages(line.attachments, all))
}

export function dropBesideImage(attachment: AskAttachment): void {
  const line = lineNow()
  if (line) changeExtras({ attachments: withoutImage(line.attachments, attachment), attachError: null })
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
      if (id && words.thing.id && words.thing.id !== id) clearBesideDraft(words.canvasId, words.thing)
      const settled = {
        ...words,
        stamping: null,
        unnamed: id === null,
        thing: id ? { ...words.thing, id } : words.thing,
      }
      /* written before it had its id, and with nothing to file them under */
      if (id) park(settled)
      return settled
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
  const { canvasId, thing, picks } = line
  const extras = extrasKey(line)
  const id = line.tried?.text === text && line.tried.extras === extras ? line.tried.id : nanoid()
  stayHere()
  const turn = takeTurn()
  if (hasArrived(id)) {
    flights.set(id, { ...line, turn, tried: { id, text, extras } })
    return arrived(id)
  }
  const { owner, at, lost, stamping, unnamed, attachments, name } = line
  const words = { owner, canvasId, thing, text, at, lost, stamping, unnamed, picks, attachments }
  flights.set(id, { ...words, name, turn, error: null, attachError: null, tried: { id, text, extras } })
  patch({ sending: id, error: null, attachError: null, back: false, tried: { id, text, extras } })
  parkLine()
  try {
    if (await usedUp(allowance)) return failed(id, null)
    /* the line may have been left while the server was asked what is left */
    if (lineNow()?.sending === id) askForId(true)
    await (lineNow()?.sending === id ? lineNow() : flights.get(id))?.stamping
    /* no picture is put on the canvas about what is gone */
    if (!thingOf(id)) return failed(id, t('ask.besideGone'))
    const attached = await uploadImages(canvasId, attachments, landed)
    const about = thingOf(id)
    if (!about) return failed(id, t('ask.besideGone'))
    const { selection, picks: own } = byId(about.targets, about.id)
    const context = askContextInput(selection, [...own, ...picks], attached)
    const { runner } = await putRequest(canvasId, { id, text, context })
    posthog.capture('chat_message_sent', {
      attachments: attached.length,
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
    const line = lineNow()
    const words = line?.sending === id ? line : flights.get(id)
    if (words) failed(id, reason(err, missing, words), missing)
  } finally {
    /* every meter on screen reads the allowance again */
    useStore.getState().allowanceChanged()
  }
}

/** What goes with the words, to tell one request from another. */
const extrasKey = ({ picks, attachments }: Pick<AskExtras, 'picks' | 'attachments'>) =>
  [...picks.map(({ kind, id }) => `${kind}:${id}`), ...attachments.map(({ preview }) => preview)].join(' ')

/** A picture has its frame: whoever has the picture now remembers it, the line, the
 *  request or the words that were kept. */
function landed(preview: string, frameId: string): void {
  const remember = <W extends Words>(words: W): W => ({
    ...words,
    attachments: withFrame(words.attachments, preview, frameId),
  })
  kept = kept.map(remember)
  for (const [flight, words] of flights) flights.set(flight, remember(words))
  useAskBeside.setState(({ line }) => ({ line: line && remember(line) }))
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

function reason(err: unknown, missing: string[], { thing, picks, attachments }: Words): string {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return t('ask.besideOffline')
  if (!missing.length) return errorMessage(err, t('ask.sendFailed'))
  const named = [...picks.map(({ id }) => id), ...attachments.flatMap(({ frameId }) => frameId ?? [])]
  const ids = thing.kind === 'page' ? [thing.id] : thing.kind === 'frames' ? thing.ids : [thing.frameId]
  if (missing.every((id) => named.includes(id) && !ids.includes(id))) return t('ask.targetGone')
  return thing.kind === 'element' && drawing(thing.frameId) ? t('ask.besideDrawing') : t('ask.besideMissing')
}

function arrived(id: string): void {
  const flight = flights.get(id)
  flights.delete(id)
  if (flight) {
    const draft = readBesideDraft(flight.canvasId, flight.thing)
    if (draft?.tried?.id === id && isSentAs(draft, draft.tried)) clearBesideDraft(flight.canvasId, flight.thing)
    releaseImages(flight.attachments)
    showAskedBeside(flight.canvasId, id, flight.turn)
  }
  if (lineNow()?.sending !== id && lineNow()?.tried?.id !== id) return
  patch({ sending: null, ...BLANK })
  leaveBeside()
}

/** `message` null: no task is left, which the wall says. `missing` is what the server no
 *  longer has: a frame or a page that was named goes, and the picture whose frame was
 *  deleted. */
function failed(id: string, message: string | null, missing: readonly string[] = []): void {
  const flight = flights.get(id)
  if (!flight) return
  if (hasArrived(id)) return arrived(id)
  if (message === null) useStore.getState().setLimitWall(true)
  const { thing, canvasId, text, tried, unnamed, name } = flight
  const line = lineNow()
  if (line?.sending === id) {
    flights.delete(id)
    patch({ sending: null, error: message, tried, ...withoutMissing(line, missing) })
    rename()
    return parkLine()
  }
  const extras = withoutMissing(flight, missing)
  /* left meanwhile. What was written about the same thing since comes after it */
  const open = line && line.canvasId === canvasId && same(thing, line.thing) ? line : null
  const since = open ?? takeKept(canvasId, thing)
  /* only now: what the browser keeps of the request itself is not written since */
  flights.delete(id)
  const typed = since?.text.trim() ?? ''
  const words = {
    text: typed ? `${text}\n${typed}` : text,
    at: Math.max(flight.at, since?.at ?? 0),
    picks: (since?.picks ?? []).reduce((picks, pick) => withPick(picks, pick, pickRoom(thing)), extras.picks),
    attachments: joined(extras.attachments, since?.attachments ?? []),
    error: message,
    tried,
  }
  if (open) {
    patch(words)
    rename()
    return parkLine()
  }
  keep({ ...flight, ...words })
  park({ ...flight, ...words })
  if (message !== null && flight.owner === wordsOwner())
    useStore.getState().pushNotice(t(unnamed ? 'ask.besideLeftLost' : 'ask.besideLeftFailed', { name }))
}

/** The pictures of both, as many as one request carries. */
function joined(first: AskAttachment[], since: AskAttachment[]): AskAttachment[] {
  releaseImages(since.slice(MAX_ATTACHMENTS - first.length))
  return [...first, ...since].slice(0, MAX_ATTACHMENTS)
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

/** The words became the brief of a duel: they are not to be sent any more. */
export function clearBeside(): void {
  writeBeside('')
  leaveBeside()
}

/** For a test, which has one page for all of its cases. */
export function forgetBeside(): void {
  closeBeside()
  kept = []
  flights.clear()
  useAskBeside.setState({ known: isKnown() })
}
