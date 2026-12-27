/* The tabs of the editor's left column, and the parts of Assets. Each browser
   keeps the ones it used last. */

const LEFT_TABS = ['layers', 'assets'] as const
export type LeftTab = (typeof LEFT_TABS)[number]

const ASSETS_PARTS = ['components', 'tokens', 'library'] as const
export type AssetsPart = (typeof ASSETS_PARTS)[number]

const TAB_KEY = 'doop:left-tab'
const PART_KEY = 'doop:assets-part'

/** The saved name when it is one of `known`, else the first of them. */
export function readChoice<T extends string>(key: string, known: readonly [T, ...T[]]): T {
  try {
    const saved = localStorage.getItem(key)
    return known.find((name) => name === saved) ?? known[0]
  } catch {
    return known[0]
  }
}

export function saveChoice(key: string, name: string): void {
  try {
    localStorage.setItem(key, name)
  } catch {
    /* private mode: the choice lasts the visit */
  }
}

export const readLeftTab = (): LeftTab => readChoice(TAB_KEY, LEFT_TABS)
export const saveLeftTab = (tab: LeftTab): void => saveChoice(TAB_KEY, tab)
export const readAssetsPart = (): AssetsPart => readChoice(PART_KEY, ASSETS_PARTS)
export const saveAssetsPart = (part: AssetsPart): void => saveChoice(PART_KEY, part)
