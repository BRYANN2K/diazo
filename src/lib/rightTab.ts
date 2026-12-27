import { readChoice, saveChoice } from './leftTabs'

/* The two tabs of the column at the right, for somebody who can edit. Each
   browser keeps the one it used last, for all its canvases. */

const RIGHT_TABS = ['settings', 'agent'] as const
export type RightTab = (typeof RIGHT_TABS)[number]

const TAB_KEY = 'doop:right-tab'

export const readRightTab = (): RightTab => readChoice(TAB_KEY, RIGHT_TABS)
export const saveRightTab = (tab: RightTab): void => saveChoice(TAB_KEY, tab)
