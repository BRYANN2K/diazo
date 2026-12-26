/* The tabs of the editor's left column, and the parts of Assets. Each browser
   keeps the ones it used last. */

/* the first is the one a browser starts on */
const LEFT_TABS = ['ask', 'layers', 'assets'] as const
export type LeftTab = (typeof LEFT_TABS)[number]

const ASSETS_PARTS = ['components', 'tokens', 'library'] as const
export type AssetsPart = (typeof ASSETS_PARTS)[number]

/* not `doop:left-tab`: what that one holds was chosen while there was no Ask
   tab, and says nothing about it */
const TAB_KEY = 'doop:column-tab'
const PART_KEY = 'doop:assets-part'

/** The saved name when it is one of `known`, else the first of them. */
function read<T extends string>(key: string, known: readonly [T, ...T[]]): T {
  try {
    const saved = localStorage.getItem(key)
    return known.find((name) => name === saved) ?? known[0]
  } catch {
    return known[0]
  }
}

function save(key: string, name: string): void {
  try {
    localStorage.setItem(key, name)
  } catch {
    /* private mode: the choice lasts the visit */
  }
}

export const readLeftTab = (): LeftTab => read(TAB_KEY, LEFT_TABS)
export const saveLeftTab = (tab: LeftTab): void => save(TAB_KEY, tab)
/** The tab on show: a guest has no Ask, and is on Layers instead. */
export const shownTab = (last: LeftTab, guest: boolean): LeftTab => (guest && last === 'ask' ? 'layers' : last)
export const readAssetsPart = (): AssetsPart => read(PART_KEY, ASSETS_PARTS)
export const saveAssetsPart = (part: AssetsPart): void => save(PART_KEY, part)
