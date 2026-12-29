import { create } from 'zustand'

/**
 * Pages shown in the place of the ones that frames hold, in this browser alone and for as long as
 * somebody looks: "Look at before" shows the page from before a comment. Nothing is loaded again
 * and nothing is written: the store, the checks, the pins and the thumbnails keep the page of now.
 * A frame that is shown this way says nothing of where its things are (FrameView.tsx,
 * frameBridge.ts), so nothing moves on the canvas.
 */
export interface Shown {
  /** frame id -> what it shows meanwhile; null: the frame was not there */
  pages: Readonly<Record<string, string | null>>
  /** its ink is on the page as long as this is shown (CanvasInk.tsx) */
  commentId?: string
}

export const usePageShown = create<{ shown: Shown | null }>(() => ({ shown: null }))

export const showPages = (shown: Shown): void => usePageShown.setState({ shown })

export const showPagesOfNow = (): void => usePageShown.setState({ shown: null })

/** What this frame shows in the place of its page: undefined, its own page. */
export const pageShownIn = (shown: Shown | null, frameId: string): string | null | undefined =>
  shown && Object.hasOwn(shown.pages, frameId) ? shown.pages[frameId] : undefined

export const isShownAnotherPage = (frameId: string): boolean =>
  pageShownIn(usePageShown.getState().shown, frameId) !== undefined
