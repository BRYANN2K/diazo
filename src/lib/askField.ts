/**
 * The Ask field's state besides its text (which is the store's composer
 * draft): the conversation it writes in, what was named with `@`, the images
 * and the selection taken off. It is one canvas's, and lives here so closing
 * Ask, or a send that failed, loses none of it.
 */
import { create } from 'zustand'
import type { AskContextInput } from '../../shared/askContext'
import { chatThreadId } from '../../shared/chat'
import { isResidentLimit } from '../components/TeamAllowance'
import { errorMessage, type Allowance } from './api'
import { askContextInput, type AskPick, type AskSelection } from './askContext'
import {
  NO_EXTRAS,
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
} from './askExtras'
import { missingIds, putRequest, usedUp } from './askRequest'
import { t } from './i18n'
import { posthog } from './posthog'
import { canEditOpenCanvas, useStore } from './store'

interface AskField extends AskExtras {
  canvasId: string | null
  /** the conversation on screen; null for a new one, undefined before the
   *  panel has picked one */
  threadId: string | null | undefined
  /** the selection taken off the field (selectionKey) */
  dismissed: string | null
}

const EMPTY = { threadId: undefined, dismissed: null, ...NO_EXTRAS }

export const useAskField = create<AskField>(() => ({ canvasId: null, ...EMPTY }))

const field = () => useAskField.getState()

/** What the field is sending. It stays there until the line is in, and is not "not sent". */
interface Leaving extends Pick<AskExtras, 'picks' | 'attachments'> {
  canvasId: string
  text: string
  /** the conversation that a later request took Agent away from: a send that fails goes back
   *  to it. None once the person went to another one by hand */
  from: Pick<AskField, 'threadId'> | null
}
let leaving: Leaving | null = null

const among = (attachments: readonly AskAttachment[], { preview }: AskAttachment) =>
  attachments.some((one) => one.preview === preview)

/** The field is `canvasId`'s from here; another canvas's leaves with it. */
export function enterAskField(canvasId: string) {
  if (field().canvasId === canvasId) return
  if (leaving) leaving.from = null
  releaseImages(field().attachments)
  useAskField.setState({ canvasId, ...EMPTY })
}

/** The conversation on screen; null for a new one. */
export function showAskThread(threadId: string | null) {
  if (leaving) leaving.from = null
  useAskField.setState({ threadId })
}

/** the requests in the order they were sent, and the last of them that Agent went to */
let turns = 0
let shownTurn = 0
export const takeTurn = () => ++turns

/** Goes to the conversation of a request that the server has, unless it already went to one
 *  sent after it: answers come in any order. */
function showSent(threadId: string, turn: number) {
  if (turn < shownTurn) return
  shownTurn = turn
  if (leaving) leaving.from ??= { threadId: field().threadId }
  useAskField.setState({ threadId })
}

/** Whether the field holds something that is neither sent nor on its way. */
function holdsUnsent(canvasId: string): boolean {
  const going = leaving?.canvasId === canvasId ? leaving : null
  const { picks, attachments } = field()
  return (
    !!typedSince(canvasId, going?.text ?? '').trim() ||
    picks.some((pick) => !going?.picks.includes(pick)) ||
    attachments.some((one) => !among(going?.attachments ?? [], one))
  )
}

/**
 * A request sent from beside a thing is the conversation of Agent from here. The tab, the
 * view and the keyboard stay as they are, so it may be behind Settings or a list. What the
 * field holds was written for the conversation it has, which then stays. What the field is
 * sending holds nothing back: the last request sent wins.
 */
export function showAskedBeside(canvasId: string, threadId: string, turn: number) {
  const s = useStore.getState()
  if (s.canvas?.id !== canvasId) return
  /* a folded column may never have been open: the field is this canvas's from here, with
     the words that a reload left */
  enterAskField(canvasId)
  s.hydrateComposerDraft(canvasId)
  if (!holdsUnsent(canvasId)) showSent(threadId, turn)
}

/** The Ask panel on one conversation, from anywhere on its canvas. */
export function openAskThread(canvasId: string, threadId: string) {
  enterAskField(canvasId)
  showAskThread(threadId)
  useStore.getState().setAskView('ask')
}

/** Point at a frame or a page by name, once. */
export function pickAskTarget(pick: AskPick) {
  useAskField.setState(({ picks }) => ({ picks: withPick(picks, pick) }))
}

export function dropAskTarget(pick: AskPick) {
  useAskField.setState(({ picks }) => ({ picks: withoutPick(picks, pick) }))
}

export function dropAskSelection(key: string) {
  useAskField.setState({ dismissed: key })
}

/** Attach the images among these files, as many as one ask carries. */
export function attachImages(files: Iterable<File>) {
  const all = [...files]
  if (all.length) useAskField.setState(({ attachments }) => withImages(attachments, all))
}

export function dropAttachment(attachment: AskAttachment) {
  useAskField.setState(({ attachments }) => ({
    attachments: withoutImage(attachments, attachment),
    attachError: null,
  }))
}

/* ---- the send ---- */

/** How long after a send a newly drawn frame still gets the camera. */
const FLY_WINDOW_MS = 3 * 60_000

let cancelFlight: (() => void) | null = null
/** counts the times the camera was told to stay */
let watches = 0

/** The camera stays where it is: no request sent until now moves it any more, not even
 *  one that is still on its way. */
export function stayHere() {
  watches++
  cancelFlight?.()
}

/**
 * After a send, the first frame that was not on the canvas before gets the
 * camera: what the agent draws streams in on screen, never somewhere the
 * person has to go and find. A store subscription rather than an effect:
 * closing Ask while the agent works must not cancel the flight. Leaving the
 * canvas does: another canvas's frames are all new to this watch. A newer
 * send replaces an older watch.
 */
function flyToNextFrame(canvasId: string, own: readonly string[]) {
  cancelFlight?.()
  const known = new Set([...(useStore.getState().canvas?.frames ?? []).map((frame) => frame.id), ...own])
  const unsubscribe = useStore.subscribe((s) => {
    /* null while a canvas loads: only a different canvas ends the watch */
    if (!s.canvas) return
    if (s.canvas.id !== canvasId) return stop()
    const arrived = s.canvas.frames.find((frame) => !known.has(frame.id))
    if (!arrived) return
    stop()
    s.requestFlyTo(arrived.id)
  })
  const timer = window.setTimeout(stop, FLY_WINDOW_MS)
  function stop() {
    unsubscribe()
    window.clearTimeout(timer)
    if (cancelFlight === stop) cancelFlight = null
  }
  cancelFlight = stop
}

/** Upload those of the images being sent that have no frame yet; the field remembers each one's. */
function uploadAttachments(canvasId: string, going: readonly AskAttachment[]): Promise<string[]> {
  const images = field().attachments.filter((one) => among(going, one))
  return uploadImages(canvasId, images, (preview, frameId) =>
    useAskField.setState(({ attachments }) => ({ attachments: withFrame(attachments, preview, frameId) })),
  )
}

export interface AskSend {
  canvasId: string
  text: string
  allowance: Allowance | null
  /** absent once it was taken off the field */
  selection?: AskSelection
  /** the line answers what the agent asked: it is part of a run already paid
   *  for, and costs no task */
  answers?: boolean
  /** an ask picked from the start: what is in the field stays there and does
   *  not go with it */
  suggested?: boolean
}

/** The line a reply points at: the conversation's last. Its first one, which
 *  names it, may be long out of the server's log. */
function lastLineOf(threadId: string): string {
  return useStore.getState().chat.find((line) => chatThreadId(line) === threadId)?.id ?? threadId
}

/**
 * Send a line. Detached from the panel, which may close meanwhile: progress
 * and failure go to the store. The text, the images and what was pointed at
 * leave the field only once the line is in, so a failure leaves them all for
 * another try.
 */
export async function sendAsk({
  canvasId,
  text,
  allowance,
  selection,
  answers = false,
  suggested = false,
}: AskSend): Promise<void> {
  const store = useStore.getState()
  if (store.composerSend?.status === 'busy') return
  const { threadId } = field()
  const turn = takeTurn()
  const { picks, attachments } = suggested ? NO_EXTRAS : field()
  leaving = { canvasId, text: suggested ? '' : text, picks, attachments, from: null }
  store.setComposerSend({ canvasId, status: 'busy' })
  const watch = watches
  try {
    /* only an editor's line runs the agent: the others write to the room */
    if (canEditOpenCanvas(store) && !answers && (await usedUp(allowance))) {
      store.setComposerSend(null)
      store.setLimitWall(true)
      if (!suggested) goBack()
      return
    }
    const attached = await uploadAttachments(canvasId, attachments)
    const context: AskContextInput | undefined = askContextInput(selection, picks, attached)
    const { line, runner } = await putRequest(canvasId, {
      text,
      ...(threadId ? { threadId: lastLineOf(threadId) } : {}),
      context,
    })
    posthog.capture('chat_message_sent', {
      attachments: attached.length,
      scope: selection?.kind ?? (picks.length ? 'named' : 'none'),
      runner: runner?.provider ?? 'default',
      thread: threadId ? 'reply' : 'new',
      suggested,
    })
    if ((line.forAgent || answers) && watch === watches) flyToNextFrame(canvasId, attached)
    store.setComposerDraft(canvasId, typedSince(canvasId, text))
    store.setComposerSend(null)
    if (field().canvasId !== canvasId) return
    showSent(chatThreadId(line), turn)
    if (suggested) return
    releaseImages(attachments)
    useAskField.setState((now) => ({
      picks: now.picks.filter((pick) => !picks.includes(pick)),
      attachments: now.attachments.filter((one) => !among(attachments, one)),
      attachError: null,
    }))
  } catch (err) {
    failed(canvasId, err)
    if (!suggested) goBack()
  } finally {
    leaving = null
    /* every meter on screen reads the allowance again */
    useStore.getState().allowanceChanged()
  }
}

/** What could not be sent is again with the conversation it was written for. */
function goBack() {
  if (leaving?.from) useAskField.setState(leaving.from)
}

/** The draft without the line that went: the next one may have been started
 *  after it meanwhile. */
function typedSince(canvasId: string, sent: string): string {
  const draft = (useStore.getState().composerDrafts[canvasId] ?? '').trimStart()
  return draft.startsWith(sent) ? draft.slice(sent.length).trimStart() : draft
}

function failed(canvasId: string, err: unknown) {
  const store = useStore.getState()
  if (isResidentLimit(err)) {
    store.setLimitWall(true)
    store.setComposerSend(null)
    return
  }
  const missing = missingIds(err)
  if (missing.length && field().canvasId === canvasId) useAskField.setState((now) => withoutMissing(now, missing))
  if (!missing.length) console.error(err)
  store.setComposerSend({
    canvasId,
    status: 'error',
    message: missing.length ? t('ask.targetGone') : errorMessage(err, t('ask.sendFailed')),
    at: Date.now(),
  })
}
