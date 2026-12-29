/** The two tabs of the column at the right, for somebody who can edit: Design, which holds
 *  the settings, then Agent. A canvas opens on Design, and no browser keeps the tab: it
 *  stays where one put it until one leaves. */
export type RightTab = 'settings' | 'agent'
export const FIRST_RIGHT_TAB: RightTab = 'settings'

/* The canvas that a prompt on Home has just made: it opens once on Agent, where the work,
   or what went wrong, is told. Kept in memory alone, so that a reload opens on Design. */
let promptedCanvas: string | null = null

export function openOnAgentOnce(canvasId: string): void {
  promptedCanvas = canvasId
}

export const firstRightTab = (canvasId: string): RightTab => (canvasId === promptedCanvas ? 'agent' : FIRST_RIGHT_TAB)

/** One has left this canvas: the next time it opens as the others do. */
export function forgetPrompted(canvasId: string): void {
  if (canvasId === promptedCanvas) promptedCanvas = null
}

/** What takes the place of the tabs, one at a time, until it is closed. No browser
 *  keeps it: a reload is back on what was there before. */
const RIGHT_LISTS = ['comments', 'memory', 'usage'] as const
export type RightList = (typeof RIGHT_LISTS)[number]

export const isRightList = (view: string): view is RightList => RIGHT_LISTS.some((list) => list === view)
