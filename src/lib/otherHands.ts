import { create } from 'zustand'
import { canBePulledTo, readSliders, type Slider } from '../../shared/sliders'
import type { Frame, ServerMessage } from '../../shared/types'
import { hasFrameWindow, onFrameChange, type SliderTexts } from './frameBridge'
import { showOthers, sliderKey } from './sliderSaves'
import { useStore } from './store'

/**
 * The hands of the others on the sliders, as the room tells them. What they pull
 * shows in the frames of this page the way one's own pull does, under one's own,
 * and is never saved, undone or read by anything that reads the frame.
 */

/** A hand that says nothing for this long is gone: its computer sleeps, or its connection hangs.
 *  It speaks every two seconds even when it is still (`HAND_STILL_MS`), so two messages can be late. */
export const HAND_LOST_MS = 5_000

interface HandValue {
  frameId: string
  text: string
  /** the hand has let go of it, and its save is on the way */
  kept: boolean
  /** the hand took this frame alone, not with others */
  isAlone: boolean
  /** when it last changed, counted over all the hands: of two hands on one slider, the last one shows */
  turn: number
}
export interface OtherHand {
  /** the account and its name, as the server knows them */
  userId?: string
  name: string
  /** by frame and by variable (`sliderKey`) */
  values: ReadonlyMap<string, HandValue>
}

export const useOtherHands = create<{ hands: Readonly<Record<string, OtherHand>> }>(() => ({ hands: {} }))

/** The hand that shows on this slider, with its value: the last one to have moved it to a value it takes. */
export function handOn(
  hands: Readonly<Record<string, OtherHand>>,
  frameId: string,
  slider: Slider,
): { hand: OtherHand; value: HandValue } | undefined {
  let last: { hand: OtherHand; value: HandValue } | undefined
  for (const hand of Object.values(hands)) {
    const value = hand.values.get(sliderKey(frameId, slider.variable))
    if (value && value.turn > (last?.value.turn ?? 0) && canBePulledTo(slider, value.text)) last = { hand, value }
  }
  return last
}

/** The frames that somebody pulls alone. One of several stays the picture it is, as on the screen of who pulls:
 *  a page of fifty would open a document for each that fits the budget, in the middle of the pull. */
export function framesAlone(hands: Readonly<Record<string, OtherHand>>): string[] {
  const alone = Object.values(hands).flatMap((hand) => [...hand.values.values()].filter((value) => value.isAlone))
  return [...new Set(alone.map((value) => value.frameId))].sort()
}

/** Whether a frame shows what others pull: not while an agent draws it, nor when it is locked. */
export const followsHands = (frame: Pick<Frame, 'id' | 'locked'>, streams: Readonly<Record<string, unknown>>) =>
  !frame.locked && !(frame.id in streams)

/* ---- in the frames ---- */

/** Each frame under a hand: its sliders, read again only when its HTML changes, and how to stop watching it. */
const watched = new Map<string, { html?: string; sliders: readonly Slider[]; stop: () => void }>()

const frameNow = (frameId: string) => useStore.getState().canvas?.frames.find((frame) => frame.id === frameId)

function textsFor(frameId: string): SliderTexts {
  const watch = watched.get(frameId)
  const frame = frameNow(frameId)
  /* one with no document here is not even read: it follows once it is drawn */
  if (!watch || !frame || frame.htmlDeferred || !hasFrameWindow(frameId)) return {}
  if (!followsHands(frame, useStore.getState().streams)) return {}
  if (watch.html !== frame.html) {
    watch.html = frame.html
    watch.sliders = readSliders(frame.html).sliders
  }
  const { hands } = useOtherHands.getState()
  return Object.fromEntries(
    watch.sliders.flatMap((slider) => {
      const on = handOn(hands, frameId, slider)
      return on ? [[slider.variable, on.value.text]] : []
    }),
  )
}

const follow = (frameId: string) => showOthers(frameId, textsFor(frameId))

let stopStore: (() => void) | null = null

function setHands(hands: Readonly<Record<string, OtherHand>>) {
  useOtherHands.setState({ hands })
  const under = new Set(Object.values(hands).flatMap((hand) => [...hand.values.values()].map((value) => value.frameId)))
  for (const [frameId, { stop }] of watched) {
    if (under.has(frameId)) continue
    stop()
    watched.delete(frameId)
    follow(frameId)
  }
  for (const frameId of under) {
    if (!watched.has(frameId))
      watched.set(frameId, { sliders: [], stop: onFrameChange(frameId, () => follow(frameId)) })
    follow(frameId)
  }
  if (under.size) stopStore ??= useStore.subscribe(onStore)
  else {
    stopStore?.()
    stopStore = null
  }
}

/** New HTML, a lock, an agent that begins or ends: it may change what a frame shows of a hand. */
function onStore(now: ReturnType<typeof useStore.getState>, prev: typeof now) {
  if (now.canvas?.id !== prev.canvas?.id) return forgetHands()
  if (now.canvas?.frames === prev.canvas?.frames && now.streams === prev.streams) return
  for (const frameId of watched.keys()) follow(frameId)
}

/* ---- from the room ---- */

const timers = new Map<string, ReturnType<typeof setTimeout>>()
let turns = 0

export function receiveHand({ pull, userId, name, pulls }: Extract<ServerMessage, { type: 'slider:pull' }>) {
  clearTimeout(timers.get(pull))
  timers.delete(pull)
  const { [pull]: before, ...others } = useOtherHands.getState().hands
  if (!pulls.length) return before && setHands(others)
  timers.set(
    pull,
    setTimeout(() => receiveHand({ type: 'slider:pull', pull, name, pulls: [] }), HAND_LOST_MS),
  )
  const values = new Map<string, HandValue>()
  for (const { variable, text, frameIds, kept = false } of pulls)
    for (const frameId of frameIds) {
      const key = sliderKey(frameId, variable)
      const old = before?.values.get(key)
      const turn = old?.text === text ? old.turn : ++turns
      /* several frames are saved one after the other: the last of them is not alone for that */
      const isAlone = old?.isAlone ?? frameIds.length === 1
      values.set(key, { frameId, text, kept, isAlone, turn })
    }
  setHands({ ...others, [pull]: { ...(userId ? { userId } : {}), name, values } })
}

/** The connection is gone, or the canvas is another one: nobody says what the others do any more. */
export function forgetHands() {
  for (const timer of timers.values()) clearTimeout(timer)
  timers.clear()
  if (Object.keys(useOtherHands.getState().hands).length) setHands({})
}
