/** The two tabs of the column at the right, for somebody who can edit. A canvas opens on
 *  Agent, and no browser keeps the tab: it stays where one put it until one leaves. */
export type RightTab = 'agent' | 'settings'
export const FIRST_RIGHT_TAB: RightTab = 'agent'

/** What takes the place of the tabs, one at a time, until it is closed. No browser
 *  keeps it: a reload is back on what was there before. */
const RIGHT_LISTS = ['comments', 'memory', 'usage'] as const
export type RightList = (typeof RIGHT_LISTS)[number]

export const isRightList = (view: string): view is RightList => RIGHT_LISTS.some((list) => list === view)
