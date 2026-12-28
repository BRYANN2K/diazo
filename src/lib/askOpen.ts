import { phoneLayout, useIsMobile } from '../hooks/use-mobile'
import { isRightList, type RightList, type RightTab } from './rightTab'
import { rightShown } from './rightView'
import { showRuns } from './runsView'
import { canCommentOpenCanvas, canEditOpenCanvas, useStore, type AskView } from './store'

/* The conversation is in the column at the right of a computer, and in a sheet
   on a phone, which starts closed. The comments, Memory and Usage are lists that
   take the place of the tabs in that column, and views of that sheet. Whether the
   conversation is in view, and every way to bring one of them in view or to put it
   away, are here. A guest has none of it: their callers leave them out. */

const LIST = '[data-right-list]'
/** what a key opened the list from; its cross gives it the keyboard back */
let opener: HTMLElement | null = null

const inView = (s: ReturnType<typeof useStore.getState>, phone: boolean) =>
  phone ? s.askSheetOpen : rightShown(s) === 'agent' && !s.uiHidden

export function useAskInView(): boolean {
  const phone = useIsMobile()
  return useStore((s) => inView(s, phone))
}

/** The view of the conversation there is to see. In the column the comments, Memory and
 *  Usage are lists of their own: one that a phone's sheet left open is the conversation
 *  here. In that sheet, people who cannot edit read three of them, and nobody has the past
 *  conversations: it shows the one there is. */
export function askViewShown(s: ReturnType<typeof useStore.getState>, inSheet: boolean): AskView {
  const edits = canEditOpenCanvas(s)
  if (inSheet && s.askView === 'past') return 'ask'
  if (inSheet) return edits || READ.includes(s.askView) ? s.askView : 'comments'
  return IN_COLUMN.includes(s.askView) || (s.askView === 'activity' && edits) ? s.askView : 'ask'
}
const READ: readonly AskView[] = ['ask', 'runs', 'comments']
const IN_COLUMN: readonly AskView[] = ['past', 'runs']

/** Whether the field of the conversation is in view: not while the past conversations,
 *  the runs, one of them or the activity are in its place. What must not outlive it asks here. */
export function useAskFieldInView(): boolean {
  const phone = useIsMobile()
  return useStore((s) => inView(s, phone) && !s.uiHidden && askViewShown(s, phone) === 'ask')
}

/** What the keyboard is on, when it is in the column. */
function focusedInColumn(): HTMLElement | null {
  const focused = document.activeElement
  return focused instanceof HTMLElement && focused.closest('[data-right-panel]') ? focused : null
}

/** One of an editor's two tabs, in the place of a list. Whatever was being typed in
 *  the other is left first, as by a click anywhere else: a hidden field must not keep
 *  the keyboard. */
export function showRightTab(tab: RightTab): void {
  const s = useStore.getState()
  if (s.rightTab !== tab || s.rightList) focusedInColumn()?.blur()
  s.setRightList(null)
  s.setRightTab(tab)
}

function openColumn(tab: RightTab): void {
  const s = useStore.getState()
  if (s.uiHidden) s.toggleUiHidden()
  opener = null
  if (!canEditOpenCanvas(s)) {
    s.setReaderShows('agent')
    return s.setReaderColumnOpen(true)
  }
  showRightTab(tab)
  s.setRightColumnOpen(true)
}

/** Brings the conversation in view, on the view it has: from a folded column,
 *  from the settings or a list, or with the interface hidden. */
export function openAsk(): void {
  if (!phoneLayout()) return openColumn('agent')
  const s = useStore.getState()
  if (s.uiHidden) s.toggleUiHidden()
  s.setAskSheetOpen(true)
}

/** Every door to a view goes through here. On a computer the comments, Memory and
 *  Usage are lists, and the others are views of the conversation. */
export function openAskView(canvasId: string, view: AskView): void {
  if (isRightList(view) && !phoneLayout()) return openList(view)
  const from = document.activeElement?.closest('[role="menu"]') ? pressedByKey() : null
  if (view === 'runs') showRuns(canvasId)
  else if (view === 'past') showPast()
  else useStore.getState().setAskView(view)
  openAsk()
  if (!from || phoneLayout()) return
  opener = from
  focusRight('[data-right-panel]')
}

/** The past conversations in the place of the one there is. What was pressed goes with it,
 *  so the keyboard starts on the way back. */
export function showPast(): void {
  useStore.getState().setAskView('past')
  toWayBack()
}

/** Gives the keyboard to the way back of the view in the column. */
export const toWayBack = () => focusRight('[data-right-panel] [data-ask-back]')

/** The keyboard goes to what a key opened in the column, once it is drawn. */
function focusRight(selector: string): void {
  requestAnimationFrame(() =>
    [...document.querySelectorAll<HTMLElement>(selector)]
      .find((panel) => panel.checkVisibility())
      ?.focus({ preventScroll: true }),
  )
}

/* ---- the lists ---- */

/** What the keyboard is on, if it is a key that brought it there. A row of a menu goes
 *  away with its menu: the button of that menu stands for it. */
function pressedByKey(): HTMLElement | null {
  const focused = document.activeElement
  if (!(focused instanceof HTMLElement) || !focused.matches(':focus-visible')) return null
  const button = focused.closest('[role="menu"]')?.getAttribute('aria-labelledby')
  return button ? document.getElementById(button) : focused
}

function openList(list: RightList): void {
  const s = useStore.getState()
  const edits = canEditOpenCanvas(s)
  if (!edits && list !== 'comments') return
  if (s.uiHidden) s.toggleUiHidden()
  const from = pressedByKey()
  opener = from
  focusedInColumn()?.blur()
  if (edits) s.setRightList({ of: list, folded: false })
  else {
    s.setReaderShows('comments')
    s.setReaderColumnOpen(true)
  }
  if (from) focusRight(LIST)
}

/** The cross of a list, and of the column of somebody who cannot edit. An editor has
 *  back what was there before: the tab, or the folded column. After a key, the keyboard
 *  goes to what opened the list, or to a door that stays, in the head; after a pointer,
 *  to the canvas, as after Esc. */
export function closeRight(): void {
  const s = useStore.getState()
  const byKey = focusedInColumn()?.matches(':focus-visible')
  if (canEditOpenCanvas(s)) s.setRightList(null)
  else s.setReaderColumnOpen(false)
  if (!byKey) return
  const back = opener?.isConnected ? opener : document.querySelector<HTMLElement>('[data-head-comments]')
  back?.focus()
}

/** The comments button of the head. */
export function toggleComments(): void {
  if (rightShown(useStore.getState()) === 'comments') closeRight()
  else openList('comments')
}

/** The button of the column: folds what it holds, and opens it again on the same. A list
 *  that is folded touches nothing that the browser keeps of an editor. */
export function foldRight(): void {
  const s = useStore.getState()
  const open = !!rightShown(s)
  if (!canEditOpenCanvas(s)) s.setReaderColumnOpen(!open)
  else if (s.rightList) s.setRightList({ ...s.rightList, folded: open })
  else s.setRightColumnOpen(!open)
}

/* ---- the conversation and the settings ---- */

/** Opens the conversation with the cursor in its field, for whoever has one: an
 *  editor writes to the agent, somebody who can only comment writes to the room.
 *  On a phone the keys and the buttons that do this are an editor's. */
export function openAskField(): void {
  const s = useStore.getState()
  const writes = phoneLayout() ? canEditOpenCanvas : canCommentOpenCanvas
  if (!s.canvas || !writes(s)) return
  s.setAskView('ask')
  openAsk()
  s.requestComposerFocus()
}

/** The settings of what is picked, or of the page: an editor's, on a computer. */
export function openSettings(): void {
  if (!phoneLayout() && canEditOpenCanvas(useStore.getState())) openColumn('settings')
}

/** Ask in the View menu: the one door that also puts it away. An editor is back
 *  on the settings; the column of somebody who cannot edit closes. */
export function toggleAsk(): void {
  const s = useStore.getState()
  if (phoneLayout()) return s.setAskSheetOpen(!s.askSheetOpen)
  if (!inView(s, false)) openAsk()
  else if (canEditOpenCanvas(s)) showRightTab('settings')
  else s.setReaderColumnOpen(false)
}
