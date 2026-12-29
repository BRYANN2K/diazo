import { phoneLayout } from '../hooks/use-mobile'

/** ⌘ on Mac, Ctrl elsewhere — for the shortcut hints in menus. */
export const MOD_KEY = /mac/i.test(navigator.platform) ? '⌘' : 'Ctrl+'

/** The ⌘ / Ctrl chords the canvas page acts on, as `[shift+]key` (key
 *  lowercased; a shifted digit by its `code`, as ⌘⇧7 types & on US keyboards). A frame document with the focus keeps them from its browser
 *  defaults (Ctrl+D bookmarking, Ctrl+K the search bar, Ctrl+± page zoom)
 *  before relaying them, since the page's own preventDefault arrives too
 *  late to reach that document. ⌘[ / ⌘] would otherwise take the frame's
 *  document back and forward in its history; `+` is listed shifted and bare,
 *  since a number pad types it without ⇧. ⌘C and ⌘X are not relayed at all:
 *  the clipboard is the frame's when text is selected in it. */
export const CANVAS_MOD_CHORDS = [
  'z',
  'shift+z',
  'y',
  'k',
  'd',
  'a',
  '.',
  'shift+h',
  'shift+l',
  '0',
  '=',
  '-',
  '+',
  'shift++',
  '[',
  ']',
  'b',
  'i',
  'u',
  'shift+x',
  'shift+7',
  'shift+8',
]

/** Canvas shortcuts must leave native fields and rich-text editors alone. */
export function isTypingTarget(target: EventTarget | null): target is HTMLElement {
  return target instanceof HTMLElement && (target.matches('input, textarea, select') || target.isContentEditable)
}

/** A swatch types nothing, so ⌘Z on it has nothing of its own to take back: inside
 *  `data-canvas-undo` it is the canvas's. */
export function leavesUndoToCanvas(target: EventTarget | null): boolean {
  return target instanceof Element && target.matches('[data-canvas-undo] input[type="color"]')
}

/** ⌘Z and ⇧⌘Z, or Ctrl+Y where that is redo. */
export function isUndoOrRedo(e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey'>): boolean {
  return ['z', 'y'].includes(e.key.toLowerCase()) && (e.metaKey || e.ctrlKey) && !e.altKey
}

/** ⌘. (Ctrl+. elsewhere): Figma's "hide UI" — only the bare chord, so
 *  ⌘⇧. and ⌥-variants stay free for the browser and the OS. */
export function isHideUiShortcut(e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>) {
  return e.key === '.' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey
}

/** Esc in a field that keeps its value when one leaves it: the old value comes
 *  back. In the tab Settings the canvas then has the keyboard (leaveField.ts). One that only ends a composition is the IME's. */
export function givesValueBack(e: { key: string; nativeEvent: { isComposing?: boolean } }): boolean {
  return e.key === 'Escape' && !e.nativeEvent.isComposing
}

/** The bare keys pressed in an open menu are the menu's: they walk its rows or find one
 *  by its first letters. The canvas listens on window, and there they are tools, or go
 *  to another frame. Esc and the chords go on. */
export function keepMenuKeys(e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'stopPropagation'>) {
  if (e.key !== 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey) e.stopPropagation()
}

/** Esc in a menu of the head at the left, or in what the tab Agent opened: it closes that alone, and the
 *  canvas, which listens on the window, lets go of nothing. Radix hears the key first, and
 *  what it closes is gone before React could stop it. The sheets of a phone stay as they are. */
export function keepEscape(e: KeyboardEvent): void {
  if (!phoneLayout()) e.stopPropagation()
}

/** An Enter that only confirms an IME composition (Chinese, Japanese,
 *  Korean input) — the text is not committed yet, so an Enter-to-send field
 *  must let it through instead of posting. Safari ends the composition
 *  before this key event fires, leaving keyCode 229 as the only tell. */
export function isComposingEnter(e: {
  key: string
  keyCode?: number
  nativeEvent?: { isComposing?: boolean }
}): boolean {
  return e.key === 'Enter' && (e.nativeEvent?.isComposing === true || e.keyCode === 229)
}

/** ⌥ on Mac, Alt elsewhere — for the shortcut hints in menus. */
export const ALT_KEY = /mac/i.test(navigator.platform) ? '⌥' : 'Alt+'

/** ⇧ on Mac, Shift elsewhere — for the shortcut hints in menus. */
export const SHIFT_KEY = /mac/i.test(navigator.platform) ? '⇧' : 'Shift+'

/** The hint for ⌘⌥↩ / Ctrl+Alt+Enter, as a tooltip shows it. */
export const PRESENT_SHORTCUT_HINT = `${MOD_KEY}${ALT_KEY}↩`

/** ⌘⌥↩ (Ctrl+Alt+Enter elsewhere): Figma's "present from this frame" — the
 *  player opens on the selected frame, else on the page's flow start. Shift
 *  is left out so the chord stays one thing. */
export function isPresentShortcut(e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>) {
  return e.key === 'Enter' && (e.metaKey || e.ctrlKey) && e.altKey && !e.shiftKey
}

/** A key landing on a control — a button, link, menu, tab, tree — belongs to
 *  that control: ↩ presses it, Tab leaves it. The canvas's traversal keys
 *  act only when nothing like that has the keyboard. */
export function isControlTarget(target: EventTarget | null): boolean {
  if (isTypingTarget(target)) return true
  if (!(target instanceof HTMLElement)) return false
  return !!target.closest(
    'button, a[href], summary, [role="button"], [role="link"], [role="menu"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], [role="listbox"], [role="tab"], [role="radio"], [role="switch"], [role="checkbox"], [role="slider"], [role="tree"], [role="treeitem"], [role="dialog"]',
  )
}

type Chord = Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>

/** ⌘A (Ctrl+A elsewhere): Figma's select all. */
export function isSelectAllShortcut(e: Chord) {
  return e.key.toLowerCase() === 'a' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey
}

export type ReorderMove = 'forward' | 'backward' | 'front' | 'back'

/** ⌘] / ⌘[ step the selection forward or backward, ⌘⌥] / ⌘⌥[ take it to
 *  the front or the back, as in Figma. Read by code as well as key: with ⌥
 *  held macOS types another character for the bracket keys. */
export function reorderShortcut(e: Chord): ReorderMove | null {
  if (!(e.metaKey || e.ctrlKey) || e.shiftKey) return null
  const right = e.key === ']' || e.code === 'BracketRight'
  const left = e.key === '[' || e.code === 'BracketLeft'
  if (!right && !left) return null
  if (e.altKey) return right ? 'front' : 'back'
  return right ? 'forward' : 'backward'
}

/** Ctrl held, on every platform (⌃ on a Mac, as in Figma) — mid-drag, the
 *  move snaps to nothing. Read while the drag runs, never at press: ⌃-click
 *  is the context menu on a Mac and the link chord elsewhere. ⌥ means
 *  duplicate on a move now, so the bypass that was its is Ctrl's. */
export function snapBypassHeld(e: Pick<MouseEvent, 'ctrlKey'>): boolean {
  return e.ctrlKey
}

/** The drag's last pointer position again, with the modifiers a key press
 *  just changed: Ctrl pressed or let go mid-drag takes the snap, and the
 *  guide it shows, away or back at once, without waiting for the pointer
 *  to move. */
export function replayWithKeys(
  at: Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>,
  key: KeyboardEvent,
): PointerEvent {
  return new PointerEvent('pointermove', {
    pointerId: at.pointerId,
    isPrimary: true,
    clientX: at.clientX,
    clientY: at.clientY,
    altKey: key.altKey,
    shiftKey: key.shiftKey,
    ctrlKey: key.ctrlKey,
    metaKey: key.metaKey,
  })
}

/** The mouse is usually let go before ⌥: the drag's own keyup listener is
 *  already gone by then, and a bare Alt keyup toggles the menu bar on Linux
 *  Firefox/WebKitGTK. After a gesture that saw ⌥, swallow the next one. */
export function swallowAltKeyupOnce() {
  const off = () => {
    window.removeEventListener('keyup', onKey, true)
    window.removeEventListener('pointerdown', off, true)
    clearTimeout(timer)
  }
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key !== 'Alt') return
    ev.preventDefault()
    off()
  }
  const timer = setTimeout(off, 2000)
  window.addEventListener('keyup', onKey, true)
  window.addEventListener('pointerdown', off, true)
}
