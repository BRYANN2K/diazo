import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { IDEA_NAMES, ideaOf, openIdeas, takenIdea, type IdeaName, type IdeasAnswer } from '../../shared/questions'
import { commentFrameId } from '../../shared/reviewInk'
import { elementIdSelector } from '../../shared/elementId'
import type { ElementComment, Frame } from '../../shared/types'
import { phoneLayout, useIsMobile } from '../hooks/use-mobile'
import type { Bounds } from './elementRotate'
import { replaceElement } from './layers'
import { closeThread, useOpenThread } from './openThread'
import { PIN, WIDE_PIN } from './pinBox'
import { useStore } from './store'

/**
 * The card that compares two ideas on the page (src/components/IdeaCard.tsx). It is the open thread
 * in another shape, `asCard` in openThread.ts: so it closes and opens as a thread does. When its
 * ideas are over, the thread takes its place and says who chose.
 */

/** What one looks at in the card: the page of now, or an idea in its place. */
export type Compared = 'before' | IdeaName
export const COMPARED: readonly Compared[] = ['before', ...IDEA_NAMES]

const ideasOf = (comments: readonly ElementComment[], id: string): IdeasAnswer | undefined =>
  openIdeas(comments.filter((c) => c.parentId === id))

/** The ideas that the open card compares, and the frame they are in. */
export function comparedNow(): { asked: IdeasAnswer; frameId: string } | undefined {
  const { id, asCard } = useOpenThread.getState()
  if (!id || !asCard || phoneLayout()) return undefined
  const { comments } = useStore.getState()
  const root = comments.find((c) => c.id === id)
  const frameId = root && commentFrameId(root)
  const asked = ideasOf(comments, id)
  return asked && frameId ? { asked, frameId } : undefined
}

/** The answer whose ideas the open card compares. */
export function useComparedId(): string | null {
  const id = useOpenThread((s) => (s.asCard ? s.id : null))
  const askedId = useStore((s) => (id === null ? undefined : ideasOf(s.comments, id)?.id))
  return (!useIsMobile() && askedId) || null
}

export const useIsComparing = (): boolean => useComparedId() !== null

/** Whether a press on its pin opens the card: on a phone the pin opens the thread. */
export const opensCard = (id: string): boolean => !phoneLayout() && !!ideasOf(useStore.getState().comments, id)

export const pinWidthOf = (id: string): number => (ideasOf(useStore.getState().comments, id) ? WIDE_PIN : PIN)

/** The page of the frame with an idea in it, as this browser shows it. Null when the thing is not there. */
export function pageWith({ html, htmlDeferred }: Frame, { question }: IdeasAnswer, name: IdeaName): string | null {
  const { html: idea, look } = ideaOf(question, name)
  const page = htmlDeferred ? null : replaceElement(html, elementIdSelector(question.place), look?.html ?? idea)
  /* the styles of a component that the page may not have */
  return page && look?.css ? page.replace('</head>', () => `${look.css}</head>`) : page
}

/** Whoever takes an idea has a notice that says so: no thread opens in the place of the card. */
export function closeCardOnTake(account: string | undefined): () => void {
  return useStore.subscribe((s, prev) => {
    const { id, asCard } = useOpenThread.getState()
    if (s.comments === prev.comments || !account || !id || !asCard || phoneLayout()) return
    const thread = s.comments.filter((c) => c.parentId === id)
    if (!openIdeas(thread) && takenIdea(thread)?.byId === account) closeThread()
  })
}

/* ---- where the thing is ---- */

interface ThingRoom {
  /** the answer whose ideas are compared: what was seen for one card says nothing to the next */
  askedId: string | null
  frameId: string | null
  now: Bounds | null
  room: Bounds | null
  /** the last page with an idea in it that the frame spoke of */
  page: string | undefined
}
const NOWHERE: ThingRoom = { askedId: null, frameId: null, now: null, room: null, page: undefined }

/** Where the thing is, and all the room that it had since the card opened, in the px of its frame. The card
 *  stands beside that room: it never lies on the bigger idea, and stays still from one to the next. */
export const useThingRoom = create<ThingRoom>(() => NOWHERE)

export function thingIsAt(
  { askedId, frameId }: { askedId: string; frameId: string },
  now: Bounds | undefined,
  page: string | undefined,
): void {
  const last = useThingRoom.getState()
  const known = last.askedId === askedId && last.frameId === frameId ? last : NOWHERE
  /* it is not in the page: the card stands beside the pin */
  if (!now) return useThingRoom.setState({ ...known, askedId, frameId, page })
  useThingRoom.setState({ askedId, frameId, now, room: known.room ? around(known.room, now) : now, page })
}

/* a page that never answers does not keep the card away */
const PLACE_WAIT_MS = 3_000

/** Whether the card has its place. It comes once the page has drawn the first idea and said where the thing
 *  is: a card that comes before moves from under the pointer, and a press on it is lost. From then on it stays. */
export function useHasPlace(askedId: string, html: string | null): boolean {
  const isKnown = useThingRoom((s) => html === null || (s.askedId === askedId && s.page === html))
  const [hasPlace, setHasPlace] = useState(isKnown)
  if (isKnown && !hasPlace) setHasPlace(true)
  useEffect(() => {
    if (hasPlace) return
    const timer = setTimeout(() => setHasPlace(true), PLACE_WAIT_MS)
    return () => clearTimeout(timer)
  }, [hasPlace])
  return hasPlace
}

/** The page changed: what the thing took before says nothing any more. */
export const settleThingRoom = (): void => useThingRoom.setState(({ now }) => ({ room: now }))

export const forgetThingRoom = (): void => useThingRoom.setState(NOWHERE)

/** The box round two boxes. */
export function around(a: Bounds, b: Bounds): Bounds {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)]
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  }
}
