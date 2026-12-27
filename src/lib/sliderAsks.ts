/**
 * The requests for a slider on the open canvas: those one writes, and those one waits for
 * (askForSlider.ts says where each stands). They are the asker's own. The browser keeps
 * them for one account, under `doop:slider-ask:<userId>:<canvasId>:<request>`, by the
 * rules of parkedWords.ts, so somebody else who signs in never reads them.
 */
import { nanoid } from 'nanoid'
import { create } from 'zustand'
import type { AskContextInput } from '../../shared/askContext'
import { isWorkOver, type Run } from '../../shared/runs'
import { readSliders } from '../../shared/sliders'
import { isResidentLimit } from '../components/TeamAllowance'
import { errorMessage } from './api'
import { stayHere } from './askField'
import {
  askState,
  isTold,
  placeKey,
  runOf,
  type AskFacts,
  type AskPlace,
  type AskState,
  type SliderAsk,
} from './askForSlider'
import { missingIds, putRequest } from './askRequest'
import { slidersOf, useReadings } from './frameReadings'
import { t } from './i18n'
import { flushWords, roomPerCanvas, SHELVES, wordsOwner, wordsShelf, type Parked } from './parkedWords'
import { posthog } from './posthog'
import { syncRun } from './runSync'
import { saidOf } from './sliderAskWords'
import { useStore } from './store'

/** One word, or a few. */
export const MAX_ASK_WORDS = 60
/** requests kept on one canvas: far more than one waits for at a time */
const ASKS_KEPT = 24
/** canvases that keep any */
const CANVASES_KEPT = 12

interface SliderAsks {
  canvasId: string | null
  /** the oldest first */
  asks: readonly SliderAsk[]
  /** the place whose field shows now: the line above the bar has its words */
  field: string | null
  /** the request whose row takes the focus as it comes */
  focusId: string | null
  /** the last time somebody asked for the cursor in the field */
  focusAt: number
  /** what a screen reader hears of a request that moved */
  said: string
}

const EMPTY = { asks: [], field: null, focusId: null, focusAt: 0, said: '' }
export const useSliderAsks = create<SliderAsks>(() => ({ canvasId: null, ...EMPTY }))
const now = () => useSliderAsks.getState()

/* ---- what the browser keeps ---- */

interface ParkedAsk extends Parked {
  ask: SliderAsk
}
const shelf = wordsShelf<ParkedAsk>(SHELVES.slider, roomPerCanvas(ASKS_KEPT, CANVASES_KEPT))
const nameOf = (canvasId: string, id: string) => `${canvasId}:${id}`

const STEPS: readonly unknown[] = ['written', 'sending', 'refused', 'sent'] satisfies SliderAsk['step'][]
const isIds = (value: unknown) => Array.isArray(value) && value.every((id) => typeof id === 'string')

/** An entry of another version of the app may be something else. */
function isAsk(value: unknown): value is SliderAsk {
  const { id, place, words, step } = (value ?? {}) as Partial<SliderAsk>
  if (typeof id !== 'string' || !STEPS.includes(step) || !place || !isIds(place.frameIds)) return false
  if (place.kind === 'page' ? typeof place.pageId !== 'string' : place.kind !== 'frames') return false
  return words === null || typeof words === 'string'
}

function park(canvasId: string, ask: SliderAsk): void {
  const text = textOf(ask).trim()
  if (ask.words !== null && !ask.words.trim()) shelf.clear(nameOf(canvasId, ask.id))
  else shelf.write(nameOf(canvasId, ask.id), { text, at: ask.at, ask })
}

/** What this account left on this canvas joins what is here. */
function load(canvasId: string): void {
  const { asks } = now()
  const here = new Set(asks.map(({ id }) => id))
  const kept = shelf.names(`${canvasId}:`).flatMap((name) => {
    const ask = shelf.read(name)?.ask
    return isAsk(ask) && !here.has(ask.id) ? [ask] : []
  })
  if (kept.length) useSliderAsks.setState({ asks: [...asks, ...kept].sort((a, b) => a.at - b.at) })
}

/* ---- the field ---- */

const asksAt = (key: string) => now().asks.filter(({ place }) => placeKey(place) === key)
/** The one that is in the field of this place: it was not sent. */
export const inField = (ask: SliderAsk) => ask.step !== 'sent' && ask.words !== null

function change(canvasId: string, id: string, patch: Partial<SliderAsk>): void {
  const ask = now().canvasId === canvasId ? now().asks.find((one) => one.id === id) : undefined
  const before = ask ?? shelf.read(nameOf(canvasId, id))?.ask
  if (!before) return
  const next = { ...before, ...patch }
  if (ask) useSliderAsks.setState(({ asks }) => ({ asks: asks.map((one) => (one.id === id ? next : one)) }))
  if (next.id !== id) shelf.clear(nameOf(canvasId, id))
  park(canvasId, next)
}

function add(place: AskPlace, words: string | null): SliderAsk {
  const ask: SliderAsk = { id: nanoid(), place, words, step: 'written', at: Date.now() }
  useSliderAsks.setState(({ asks }) => ({ asks: [...asks, ask] }))
  return ask
}

function forget(canvasId: string, id: string): void {
  shelf.clear(nameOf(canvasId, id))
  if (now().canvasId === canvasId) useSliderAsks.setState(({ asks }) => ({ asks: asks.filter((ask) => ask.id !== id) }))
}

/** "+": opens the field of this place, or puts the cursor back in it. */
export function openSliderField(place: AskPlace): void {
  if (!asksAt(placeKey(place)).some(inField)) add(place, '')
  useSliderAsks.setState({ focusAt: Date.now() })
}

export function writeSliderAsk(id: string, words: string): void {
  const { canvasId, asks } = now()
  const ask = asks.find((one) => one.id === id)
  if (!canvasId || !ask || ask.step === 'sending') return
  /* other words are another request: the one that was refused may have arrived after all */
  const fresh = ask.step === 'refused' ? { id: nanoid(), step: 'written' as const, error: undefined } : {}
  change(canvasId, id, { words: words.slice(0, MAX_ASK_WORDS), at: Date.now(), ...fresh })
}

/** Esc, or the cross of a row: it goes, with its words. */
export function dropSliderAsk(id: string): void {
  const { canvasId } = now()
  if (canvasId) forget(canvasId, id)
}

/** The field was left. With nothing in it, it closes; with words, it stays. */
export function leaveSliderField(id: string): void {
  const ask = now().asks.find((one) => one.id === id)
  if (ask?.step === 'written' && !ask.words?.trim()) dropSliderAsk(id)
}

/** The same for a field that went out of view. */
export function leaveSliderPlace(key: string): void {
  for (const ask of asksAt(key)) if (inField(ask)) leaveSliderField(ask.id)
}

/* ---- the send ---- */

const flights = new Set<string>()

/** "birds." ends one sentence, not two. */
const bare = (words: string) => words.trim().replace(/[\s.!?…]+$/u, '')

/** What the agent reads, and what one reads in Agent. */
export function textOf({ words, place }: Pick<SliderAsk, 'words' | 'place'>): string {
  const isEach = place.kind === 'page' || place.frameIds.length > 1
  if (words === null) return t(isEach ? 'tune.askSomeEach' : 'tune.askSome')
  return t(isEach ? 'tune.askOneEach' : 'tune.askOne', { words: bare(words) || words.trim() })
}

/** What it is about, as it is now. Undefined once all of it was deleted. */
function contextOf(canvasId: string, place: AskPlace): AskContextInput | undefined {
  const { canvas } = useStore.getState()
  if (place.kind === 'page') return { pages: [place.pageId] }
  /* on another canvas since: the server knows what is left of this one */
  const isHere = canvas?.id === canvasId
  const left = place.frameIds.filter((id) => !isHere || canvas.frames.some((frame) => frame.id === id))
  return left.length ? { frames: left } : undefined
}

const hasLine = (id: string) => useStore.getState().chat.some((line) => line.id === id)

/** "Give me some", for a place that has none. Pressed again after it was refused, it is the same request. */
export function askForSome(place: AskPlace): void {
  const { canvasId } = now()
  if (!canvasId) return
  const last = asksAt(placeKey(place)).filter(({ words }) => words === null)
  const waits = last.find(({ step, id }) => step === 'refused' || flights.has(id))
  /* what a request that is over says gives its place to the new one */
  for (const ask of last) if (ask !== waits) forget(canvasId, ask.id)
  void sendSliderAsk((waits ?? add(place, null)).id)
}

/** Sends one request, once: Enter twice, a lost answer and a second try have the same id. Neither the tab, nor
 *  what Agent shows, nor the camera moves. */
export async function sendSliderAsk(id: string): Promise<void> {
  const { canvasId, asks } = now()
  const ask = asks.find((one) => one.id === id)
  if (!canvasId || !ask || flights.has(id) || ask.step === 'sent') return
  if (ask.words !== null && !ask.words.trim()) return
  const owner = wordsOwner()
  flights.add(id)
  stayHere()
  change(canvasId, id, { step: 'sending', error: undefined })
  /* a reload in the middle finds it */
  flushWords()
  const end = (patch: Partial<SliderAsk>) => {
    if (owner === wordsOwner()) change(canvasId, id, patch)
  }
  const isInView = () => now().canvasId === canvasId && now().field === placeKey(ask.place)
  try {
    const context = contextOf(canvasId, ask.place)
    if (!context) return end({ step: 'refused', error: t('ask.besideMissing') })
    const { runner } = await putRequest(canvasId, { id, text: textOf(ask), context })
    if (isInView() || ask.words === null) useSliderAsks.setState({ focusId: id })
    end({ step: 'sent' })
    posthog.capture('chat_message_sent', {
      attachments: 0,
      scope: ask.place.kind,
      runner: runner?.provider ?? 'default',
      thread: 'new',
      suggested: ask.words === null,
      slider: true,
    })
  } catch (err) {
    /* the room told the line before the answer was lost */
    if (hasLine(id)) return end({ step: 'sent' })
    if (isResidentLimit(err)) {
      useStore.getState().setLimitWall(true)
      if (ask.words !== null) return end({ step: 'written' })
      return owner === wordsOwner() ? forget(canvasId, id) : undefined
    }
    const isMissing = missingIds(err).length > 0
    if (!isMissing) console.error(err)
    end({ step: 'refused', error: reasonOf(err, isMissing) })
    if (ask.words !== null && !isInView() && owner === wordsOwner())
      useStore.getState().pushNotice(t('tune.askLeft', { words: ask.words }))
  } finally {
    flights.delete(id)
    /* every meter on screen reads the allowance again */
    useStore.getState().allowanceChanged()
  }
}

function reasonOf(err: unknown, isMissing: boolean): string {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return t('ask.besideOffline')
  return isMissing ? t('ask.besideMissing') : errorMessage(err, t('ask.sendFailed'))
}

/** Another account sits here: what is in memory goes too. */
export function forgetSliderAsks(): void {
  const { canvasId } = now()
  useSliderAsks.setState(EMPTY)
  if (canvasId) load(canvasId)
}

/* ---- what became of them ---- */

/** The room has told all that it has: what was on its way when the page went is known now, and a request whose
 *  run the server gives no more goes, in silence. */
export function sliderAsksMet(canvasId: string, runs: readonly Run[]): void {
  if (now().canvasId !== canvasId) return
  load(canvasId)
  for (const ask of now().asks) {
    if (flights.has(ask.id)) continue
    if (ask.step === 'sent') {
      if (!runOf(ask, runs)) forget(canvasId, ask.id)
    } else if (hasLine(ask.id)) change(canvasId, ask.id, { step: 'sent' })
    else if (ask.step === 'sending')
      if (ask.words === null) forget(canvasId, ask.id)
      else change(canvasId, ask.id, { step: 'written' })
  }
}

/** The sliders of a frame as the server has them, for a request whose place is not in view. */
export function variablesOf(frameId: string): readonly string[] | null | undefined {
  const { canvas, streams } = useStore.getState()
  const frame = canvas?.frames.find((one) => one.id === frameId)
  if (!frame) return undefined
  if (frame.htmlDeferred || streams[frameId]) return null
  const { read } = useReadings.getState()
  /* the rows of several frames follow this reading: the request goes when they have the slider */
  const sliders = read.has(frameId) ? slidersOf(read, frame) : readSliders(frame.html).sliders
  return sliders?.map(({ variable }) => variable) ?? null
}

export function factsNow(slidersOf: AskFacts['slidersOf']): AskFacts {
  const { runs, runEvents, chat } = useStore.getState()
  return { runs, runEvents, chat, slidersOf }
}

/** Follows them for as long as the canvas is open, also those whose place is out of view: it says what became of
 *  one, and forgets the one whose slider came. */
export function watchSliderAsks(canvasId: string): () => void {
  useSliderAsks.setState({ canvasId, ...EMPTY })
  load(canvasId)
  const last = new Map<string, AskState['is']>()
  /* what was so when the page came is read there, not said */
  const old = new Set(now().asks.map(({ id }) => id))
  const synced = new Set<string>()

  const look = () => {
    if (useStore.getState().canvas?.id !== canvasId) return
    for (const ask of now().asks) {
      if (ask.step !== 'sent') continue
      const facts = factsNow(variablesOf)
      const state = askState(ask, facts)
      const run = runOf(ask, facts.runs)
      if (run && isWorkOver(run.state) && !isTold(run, facts.runEvents[run.id] ?? []) && !synced.has(run.id)) {
        synced.add(run.id)
        void syncRun(run.id, { tail: true })
      }
      if (state.is === 'reading' || state.is === 'gone') continue
      const before = last.get(ask.id)
      last.set(ask.id, state.is)
      const said = before === undefined && old.has(ask.id) ? null : before !== state.is && saidOf(ask, state, before)
      if (said) useSliderAsks.setState({ said })
      if (state.is === 'here') forget(canvasId, ask.id)
    }
  }
  const stops = [
    useStore.subscribe((s, was) => {
      const isSame =
        s.runs === was.runs &&
        s.runEvents === was.runEvents &&
        s.chat === was.chat &&
        s.canvas === was.canvas &&
        s.streams === was.streams
      if (!isSame && now().asks.length) look()
    }),
    useReadings.subscribe(() => now().asks.length && look()),
    useSliderAsks.subscribe((s, was) => {
      if (s.asks !== was.asks && s.asks.some(({ step }) => step === 'sent')) look()
    }),
  ]
  return () => {
    for (const stop of stops) stop()
    flushWords()
    useSliderAsks.setState({ canvasId: null, ...EMPTY })
  }
}
