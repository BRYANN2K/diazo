import { readChoice, saveChoice } from './leftTabs'

/* The two tabs of the column at the right, for somebody who can edit. Each
   browser keeps the one it used last, for all its canvases. */

const RIGHT_TABS = ['settings', 'agent'] as const
export type RightTab = (typeof RIGHT_TABS)[number]

/** What takes the place of the tabs, one at a time, until it is closed. No browser
 *  keeps it: a reload is back on what was there before. */
const RIGHT_LISTS = ['comments', 'memory', 'usage'] as const
export type RightList = (typeof RIGHT_LISTS)[number]

export const isRightList = (view: string): view is RightList => RIGHT_LISTS.some((list) => list === view)

const TAB_KEY = 'doop:right-tab'

export const readRightTab = (): RightTab => readChoice(TAB_KEY, RIGHT_TABS)
export const saveRightTab = (tab: RightTab): void => saveChoice(TAB_KEY, tab)
